/* ============================================================
 * ArkWork — Builtin Skill: file-editor
 * v0.16.0 初版 / v0.50.0 退役（D253）/ v0.51.0 恢复并增强（D255）
 *
 * 对文件执行搜索替换编辑。v0.51.0 增强：
 *  1. 读取走 detectEncoding 自动判码（v0.49.0 F-C1 同源真源 fs/text.ts）——
 *     GBK 等非 UTF-8 文件可正常编辑（不再硬编码 utf-8 读出乱码致 oldStr 永不命中），
 *     写回恒 UTF-8（F-C3 契约：写路径恒 UTF-8）；binary 文件拒绝编辑；
 *  2. CRLF 容错（唯一容错档）—— 模型按 file-reader 输出（LF）逐字复制的 oldStr
 *     可命中 CRLF 文件（Windows 实机痛点）；命中后在归一文本上替换并统一 LF 写回；
 *     不做弯引号/Unicode 归一（过度容错会掩盖模型转义错误）。
 * 保留防线：0/多命中引导报错（D222 / F5）/ 控制字符路径守卫（D246）/ 锁重试（D243）/
 * 受保护路径 / plan 禁写 / 越界拒绝。
 * ============================================================ */
import { readFile, writeFile, stat } from 'node:fs/promises'
import {
  getWorkspaceDirFromCtx,
  resolveWorkspacePath,
  isInsideWorkspace,
  isProtectedPath,
  logInfo,
  logError,
  type FileToolContext,
} from './file-tool-safety.js'
import { invalidateReadsOf } from './read-repeat-guard.js'
// v0.31.0 B5：agent 写盘登记（chokidar 批次归因 origin='agent' 的依据；TC-WATCH-003）
import { markAgentWrite } from '../../fs/agent-writes.js'
// v0.48.3（D243 / F6 / W7）：撞锁退避重试单一事实源
import { withLockRetry } from '../../fs/atomic-rename.js'
// v0.49.0（F-C1）：读取自动判编码 —— 复用主进程唯一编码真源（BOM → NUL → 严格
// UTF-8 → CJK 启发式），不再硬编码 utf-8 读 GBK/Big5 等文件出乱码。
import { detectEncoding, decodeBuffer } from '../../fs/text.js'
import { resolveEffectiveMode } from '../session-mode.js'
import type { SkillContext } from '../registry.js'

export interface FileEditorArgs {
  path: string
  oldStr: string
  newStr: string
  /** true = 替换所有匹配；false（默认）= 替换第一次出现 */
  all?: boolean
}

export interface FileEditorResult {
  path: string
  replacements: number
  /** v0.51.0：本次是否经 CRLF 归一容错命中（诊断通道留人话——纪律⑨） */
  crlfNormalized?: boolean
  /** v0.51.0：源文件探测编码（写回恒 UTF-8，非 UTF-8 源文件经此提示） */
  encoding?: string
}

export async function fileEditor(
  args: FileEditorArgs,
  ctx: FileToolContext,
): Promise<FileEditorResult | { status: 'failed'; error: string }> {
  const rawPath = (args.path ?? '').trim()
  const oldStr = args.oldStr ?? ''
  if (!rawPath) {
    return { status: 'failed', error: 'file-editor: path 不能为空' }
  }
  // v0.48.3（D246 / F8c）：JSON 转义歧义守卫（与 file-writer 同款）——
  // `C:\temp` 的 `\t` 被 JSON 解析为制表符时路径静默损坏，尽早拒绝并给转义指引
  if (/[\u0000-\u001F]/.test(rawPath)) {
    return {
      status: 'failed',
      error:
        `file-editor: path 含控制字符（可能是 JSON 转义歧义，如 "C:\\temp" 的 \\t 被解析为制表符）。` +
        `请把路径中的反斜杠写成 \\\\ 或改用 / 分隔（如 "C:/temp" 或 "src/main/x.ts"）后重试。`,
    }
  }
  if (oldStr === '') {
    return { status: 'failed', error: 'file-editor: oldStr 不能为空（避免无意义替换）' }
  }
  if (typeof args.newStr !== 'string') {
    return {
      status: 'failed',
      error: `file-editor: 参数 newStr 必须是字符串（当前类型=${typeof args.newStr}）。`,
    }
  }

  const workspaceDir = await getWorkspaceDirFromCtx(ctx)
  const { abs, rel } = resolveWorkspacePath(rawPath, workspaceDir)

  // v0.28.0：写守卫模式感知（与 file-writer 同规则：plan 禁写、仅 bypass 穿透受保护路径）
  const mode = await resolveEffectiveMode(workspaceDir)

  if (!isInsideWorkspace(rel)) {
    return { status: 'failed', error: `file-editor: 路径越界（${rawPath} 不在工作区内）` }
  }
  if (mode === 'plan') {
    return {
      status: 'failed',
      error: 'file-editor: 当前为 Plan 模式，禁止编辑文件。请切换权限模式（如 default / autoApprove）后再执行编辑。',
    }
  }
  if (isProtectedPath(abs) && mode !== 'bypassPermissions') {
    return { status: 'failed', error: `file-editor: 禁止编辑受保护路径 ${rawPath}` }
  }

  try {
    // v0.51.0（A1.3）：先读字节判编码再解码 —— GBK 等文件按探测编码解码后正常编辑；
    // binary 文件不编辑（文本工具无意义且易损坏）。
    const buf = await readFile(abs)
    const encoding = detectEncoding(buf)
    if (encoding === 'binary') {
      return {
        status: 'failed',
        error: `file-editor: ${rawPath} 是二进制文件，文本编辑工具无法处理。`,
      }
    }
    const diskContent = decodeBuffer(buf, encoding)
    // v0.28.0（F5）：对齐 Claude Code Edit 的引导性报错——
    // 未命中 → 引导先 grep 核对原文；多命中且未传 all → 拒绝模糊替换并给出两条出路。
    // v0.51.0：CRLF 容错 —— 精确 0 命中时按 `\r\n → \n` 归一两侧再匹配；
    // 命中则在归一文本上完成替换并统一 LF 写回（写路径恒 LF/UTF-8 语义）。
    let occurrences = diskContent.split(oldStr).length - 1
    let working = diskContent
    let crlfNormalized = false
    if (occurrences === 0 && diskContent.includes('\r\n')) {
      const normalized = diskContent.replace(/\r\n/g, '\n')
      const normalizedOld = oldStr.replace(/\r\n/g, '\n')
      const nOcc = normalized.split(normalizedOld).length - 1
      if (nOcc > 0) {
        working = normalized
        occurrences = nOcc
        crlfNormalized = true
      }
    }
    if (occurrences === 0) {
      return {
        status: 'failed',
        error:
          `file-editor: 在 ${rawPath} 中未找到 oldStr（匹配 0 处）。` +
          '请先用 grep-search 查看目标文件原文（注意空格/缩进/换行差异），按原文逐字复制后重试。',
      }
    }
    if (!args.all && occurrences > 1) {
      return {
        status: 'failed',
        error:
          `file-editor: oldStr 匹配到 ${occurrences} 处，为避免误伤已拒绝本次编辑。请二选一：` +
          `① 扩大 oldStr 的上下文使其在文件中唯一；② 传 all=true 替换全部 ${occurrences} 处。`,
      }
    }

    const newStr = args.newStr.replace(/\r\n/g, '\n')
    let replacements = 0
    let newContent: string
    if (args.all) {
      const parts = working.split(crlfNormalized ? oldStr.replace(/\r\n/g, '\n') : oldStr)
      replacements = parts.length - 1
      newContent = parts.join(newStr)
    } else {
      newContent = working.replace(crlfNormalized ? oldStr.replace(/\r\n/g, '\n') : oldStr, newStr)
      replacements = 1
    }

    // v0.48.3（D243 / W7）：撞锁退避重试 ×3 —— Windows 杀毒/索引器/OneDrive 瞬时持锁。
    // 写回恒 UTF-8（F-C3 契约）：非 UTF-8 源文件经本次编辑转为 UTF-8。
    await withLockRetry(() => writeFile(abs, newContent, 'utf-8'), { retries: 3 })
    // v0.31.0 B5：登记 agent 写盘（5s TTL；未登记只会降级为 external，事件不丢 —— §6.4）
    markAgentWrite(abs)
    // 写后大小校验（非严格字节比对：文本替换后行数变化，只防「文件消失/清空」级异常）
    const after = await stat(abs)
    if (!after.isFile() || (newContent.length > 0 && after.size === 0)) {
      return {
        status: 'failed',
        error: `file-editor: 编辑后文件异常（大小 0），可能被杀毒软件/云同步占用截断，请重试。`,
      }
    }
    await logInfo(
      'Tool',
      `file-editor: ${rawPath} replacements=${replacements}${crlfNormalized ? ' (crlf-normalized)' : ''} encoding=${encoding}`,
      ctx.taskId,
    )
    // v0.24.0：文件已变更，清除该路径的重复读记录（改后重读验证是合法行为）
    invalidateReadsOf(ctx as SkillContext, rawPath)
    return {
      path: rawPath,
      replacements,
      ...(crlfNormalized ? { crlfNormalized: true } : {}),
      ...(encoding !== 'utf-8' ? { encoding } : {}),
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    await logError('Tool', `file-editor failed: ${error}`, ctx.taskId)
    return { status: 'failed', error: `file-editor: ${error}` }
  }
}
