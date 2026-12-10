/* ============================================================
 * ArkWork — Builtin Skill: file-writer
 * v0.16.0 初版 / v0.50.0 退役（D253）/ v0.51.0 恢复并增强（D255）
 *
 * 将文本内容写入工作区文件。v0.50.0 实机教训：写入统一走 shell 后，
 * Windows + qwen3.8 27b 写文件持续失败（PowerShell 转义歧义 / 16KB 命令
 * 长度上限 / 15s 超时）——业界对标（Codex apply_patch / DeepSeek Harness
 * dsh / Claude Code Write）一致做法是内置工具直写、shell 只留构建运行，
 * 故本工具恢复为一等写入通道（设计：docs/versions/v0.51.0/04-system-design.md §2.1）。
 *
 * v0.51.0 增强：
 *  1. append 追加模式 —— 大文件分块写（先写首块，后续 append=true 追加），
 *     绕开弱模型单轮输出长度与超时约束（OpenHands insert_line 范式）；
 *  2. 单次内容上限 2MiB —— 超限拒绝并给分块指引；
 *  3. 写后字节校验 —— stat 比对预期字节数，防杀毒/云同步静默截断（Claude Code 范式）；
 *  4. ensureParentDir 用 path.dirname（D249 口径）。
 * 保留防线：控制字符路径守卫（D246）/ 锁重试（D243）/ 受保护路径 / plan 禁写 / 越界拒绝。
 * 编码恒 UTF-8（F-C3 契约不变）。
 * ============================================================ */
import { writeFile, stat } from 'node:fs/promises'
import {
  getWorkspaceDirFromCtx,
  resolveWorkspacePath,
  isInsideWorkspace,
  isProtectedPath,
  ensureParentDir,
  logInfo,
  logError,
  type FileToolContext,
} from './file-tool-safety.js'
import { invalidateReadsOf } from './read-repeat-guard.js'
// v0.31.0 B5：agent 写盘登记（chokidar 批次归因 origin='agent' 的依据；TC-WATCH-003）
import { markAgentWrite } from '../../fs/agent-writes.js'
// v0.48.3（D243 / F6 / W7）：writeFile 撞锁退避重试（Windows 杀毒/索引器/OneDrive
// 瞬时持锁 → EPERM/EACCES/EBUSY；与 store/db.ts D119 同参）——单一事实源 fs/atomic-rename.ts
import { withLockRetry } from '../../fs/atomic-rename.js'
import { resolveEffectiveMode } from '../session-mode.js'
import type { SkillContext } from '../registry.js'

export interface FileWriterArgs {
  path: string
  content: string
  /** 是否覆盖已存在文件（默认 false） */
  overwrite?: boolean
  /** v0.51.0：追加到文件尾（大文件分块写；文件不存在时等效首块新建） */
  append?: boolean
}

export interface FileWriterResult {
  path: string
  bytes: number
  lines: number
  created: boolean
  /** v0.51.0：本次是否为追加写 */
  appended?: boolean
}

/** v0.51.0：单次调用内容字节上限（2MiB）。超限引导分块 append——弱模型单轮
 * 输出远达不到此限；上限只为兜住异常放大（死循环拼接），不是常规路径约束。 */
export const MAX_CONTENT_BYTES = 2 * 1024 * 1024

export async function fileWriter(
  args: FileWriterArgs,
  ctx: FileToolContext,
): Promise<FileWriterResult | { status: 'failed'; error: string }> {
  const rawPath = (args.path ?? '').trim()
  if (!rawPath) {
    return { status: 'failed', error: 'file-writer: path 不能为空' }
  }
  // v0.48.3（D246 / F8c）：JSON 转义歧义守卫 —— 模型发 `C:\temp` 这类 Windows 路径时，
  // `\t` 会被 JSON 解析为制表符（解析**成功**但路径已损坏），写入落到 `C:<TAB>emp`
  // 形态的诡异路径且无从自查。含控制字符的 path 直接拒绝并给出转义写法指引。
  if (/[\u0000-\u001F]/.test(rawPath)) {
    return {
      status: 'failed',
      error:
        `file-writer: path 含控制字符（可能是 JSON 转义歧义，如 "C:\\temp" 的 \\t 被解析为制表符）。` +
        `请把路径中的反斜杠写成 \\\\ 或改用 / 分隔（如 "C:/temp" 或 "src/main/x.ts"）后重试。`,
    }
  }
  // v0.51.0：content 非字符串防御（v0.17.5 既有形态）——对象/数组直接拒绝并给字段名提示
  const content = args.content
  if (typeof content !== 'string') {
    const detail = `file-writer: 参数 content 必须是字符串（当前类型=${typeof content}）。` +
      `请检查 JSON 参数序列化——多行代码/反引号字符串必须放在 "content" 字段的字符串值里，不要嵌套对象/数组。`
    await logError('Tool', detail, ctx.taskId)
    return { status: 'failed', error: detail }
  }
  const contentBytes = Buffer.byteLength(content, 'utf-8')
  if (contentBytes > MAX_CONTENT_BYTES) {
    return {
      status: 'failed',
      error:
        `file-writer: 单次写入内容过大（${contentBytes} 字节 > 上限 ${MAX_CONTENT_BYTES} 字节）。` +
        `请分块写入：先写第一块（overwrite=true 或新建），后续每块传 append=true 追加到文件尾。`,
    }
  }
  const workspaceDir = await getWorkspaceDirFromCtx(ctx)
  const { abs, rel } = resolveWorkspacePath(rawPath, workspaceDir)

  // v0.28.0：写守卫模式感知（fail-closed——解析失败按 default 处理，宁可多拦）。
  // plan 整体禁写（补齐缺口：此前 plan 不拦文件写工具）；
  // 仅 bypassPermissions 可穿透受保护路径。
  const mode = await resolveEffectiveMode(workspaceDir)

  if (!isInsideWorkspace(rel)) {
    return { status: 'failed', error: `file-writer: 路径越界（${rawPath} 不在工作区内）` }
  }
  if (mode === 'plan') {
    return {
      status: 'failed',
      error: 'file-writer: 当前为 Plan 模式，禁止写入文件。请切换权限模式（如 default / autoApprove）后再执行写入。',
    }
  }
  if (isProtectedPath(abs) && mode !== 'bypassPermissions') {
    return { status: 'failed', error: `file-writer: 禁止写入受保护路径 ${rawPath}` }
  }

  try {
    await ensureParentDir(abs)
    const existed = await stat(abs).then((s) => s.isFile(), () => false)
    const appending = args.append === true
    if (existed && !appending && !args.overwrite) {
      return {
        status: 'failed',
        error: `file-writer: ${rawPath} 已存在。三选一：覆盖传 overwrite=true；追加传 append=true；改用 file-editor 定点编辑。`,
      }
    }

    // v0.48.3（D243 / W7）：撞锁退避重试 —— Windows 杀毒/索引器/OneDrive 瞬时持锁
    // 消化为不可感知的重试；耗尽仍失败走既有错误链（纪律㊲：失败出口 = 下方 catch）。
    // append 走 appendFile 语义：用 writeFile 的 flag:'a' 实现（withLockRetry 包装同一调用）。
    const prevSize = existed ? (await stat(abs)).size : 0
    await withLockRetry(
      () => writeFile(abs, content, appending ? { encoding: 'utf-8', flag: 'a' } : 'utf-8'),
      { retries: 3 },
    )

    // v0.51.0（A1.2）：写后字节校验 —— 防杀毒/云同步静默截断（Claude Code 范式）。
    // 预期字节数：覆盖/新建 = contentBytes；追加 = prevSize + contentBytes。
    // 字节数按 utf-8 编码计（写盘就是 utf-8），stat.size 是磁盘字节——两者必须一致。
    const after = await stat(abs)
    const expected = appending ? prevSize + contentBytes : contentBytes
    if (after.size !== expected) {
      const detail =
        `file-writer: 写入后字节数不符（磁盘 ${after.size} ≠ 预期 ${expected}）。` +
        `可能被杀毒软件/云同步（OneDrive 等）截断或占用，请重试一次；仍失败请检查该目录的同步状态。`
      await logError('Tool', `file-writer byte mismatch: ${rawPath} disk=${after.size} expected=${expected}`, ctx.taskId)
      return { status: 'failed', error: detail }
    }

    // v0.31.0 B5：登记 agent 写盘（5s TTL；未登记只会降级为 external，事件不丢 —— §6.4）
    markAgentWrite(abs)
    const lines = content.split('\n').length
    await logInfo(
      'Tool',
      `file-writer: ${rawPath} (${contentBytes} bytes, ${appending ? '追加' : existed ? '覆盖' : '新建'})`,
      ctx.taskId,
    )
    // v0.24.0：文件已变更，清除该路径的重复读记录
    invalidateReadsOf(ctx as SkillContext, rawPath)
    return {
      path: rawPath,
      bytes: contentBytes,
      lines,
      created: !existed,
      ...(appending ? { appended: true } : {}),
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    // v0.28.0（F7）：失败信息附元信息（绝对路径 + errno 代码 + 对应建议），减少模型盲试
    const code = (err as NodeJS.ErrnoException)?.code ?? ''
    const hint =
      code === 'EACCES' || code === 'EPERM'
        ? '权限不足，请检查目标文件的读写权限。'
        : code === 'EISDIR'
          ? '目标路径是目录，请改用具体文件路径。'
          : code === 'ENOSPC'
            ? '磁盘空间不足，请清理后重试。'
            : code === 'ENOENT'
              ? '路径中某一级不存在，请确认路径拼写。'
              : '请确认路径与权限后重试。'
    const friendly =
      /data argument/i.test(error) || /must be of type string/i.test(error)
        ? `file-writer: 写入失败——参数 content 类型/格式不合法（${error}）。` +
          `请确认 content 是字符串而不是对象/数组，必要时把代码块用 \\n 拼接后放入 content 字符串。`
        : `file-writer: 写入失败：${error}${code ? ` [${code}]` : ''}（path=${abs}）。${hint}`
    await logError('Tool', `file-writer failed: ${friendly}`, ctx.taskId)
    return { status: 'failed', error: friendly }
  }
}
