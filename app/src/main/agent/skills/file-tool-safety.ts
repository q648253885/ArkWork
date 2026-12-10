/* ============================================================
 * ArkWork — 文件工具安全边界与日志（v0.16.0）
 * 与主 logger 动态解耦，便于单元测试不加载 electron 模块图。
 * ============================================================ */
import { dirname, isAbsolute, resolve, relative } from 'node:path'
import { mkdir } from 'node:fs/promises'
// v0.51.0（D255）：写入类技能恢复，ensureParentDir 随之恢复（实现用 path.dirname
// —— D249 教训：手工切片只认 `/`，win32 反斜杠绝对路径 parent 恒空 → 父目录从不创建）
// v0.48.3（F5）：归一化单一事实源在 permissions.ts（不复制实现——纪律⑦；
// permissions.ts 顶层仅常量表定义，静态导入无副作用，不拖 electron 模块图）
import { normalizeForProtectedMatch } from '../permissions.js'

/** 文件工具所需的最小 SkillContext，避免循环依赖 registry.ts */
export interface FileToolContext {
  taskId: string
  signal: AbortSignal
  workspaceDir?: string
}

/** 受保护路径：与 permissions.ts 保持一致，避免文件工具误写关键文件 */
export const PROTECTED_PATHS: RegExp[] = [
  /(?:^|\/)\.git\/.+/,
  /(?:^|\/)\.arkwork\/.+/,
  /(^|\/)\.env(\.|$)/,
  /(^|\/)\.env\..+/,
  /(^|\/)\.gitignore$/,
  /(^|\/)secrets\/.+/,
  /(^|\/)\..*\.pem$/,
  /(^|\/)\..*\.key$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)pnpm-lock\.yaml$/,
  /(^|\/)yarn\.lock$/,
  // v0.17.x：工作区根目录 tasks.json 是 ArkWork 自身的任务存储，Agent 误写为
  // 自建清单会覆盖任务列表并导致 store 解析崩溃（items.findIndex）。禁止写入。
  /(?:^|\/)tasks\.json$/,
]

/** 解析相对于工作区的绝对路径 */
export function resolveWorkspacePath(
  rawPath: string,
  workspaceDir: string,
): { abs: string; rel: string } {
  const abs = isAbsolute(rawPath) ? rawPath : resolve(workspaceDir, rawPath)
  const rel = relative(workspaceDir, abs)
  return { abs, rel }
}

/** 检查路径是否在工作区内 */
export function isInsideWorkspace(rel: string): boolean {
  return !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * 取父目录（v0.49.0 D249 口径：必须用 path.dirname，禁止手工切片；
 * `.`（posix 裸文件名）与根（parent === abs）返回 '' 空串守卫——行为与旧实现一致）。
 * 独立导出供 file-writer 复用与真值表用例直引。
 */
export function parentDirOf(abs: string): string {
  const parent = dirname(abs)
  // `.`（posix 裸文件名）与根（parent === abs）都不产父目录，行为与旧实现一致
  return parent === abs || parent === '.' ? '' : parent
}

/**
 * v0.51.0（D255）：恢复父目录创建（v0.50.0 随写入类技能退役移除）。
 * dirname 跨平台正确处理 `/` 与 `\`；mkdir recursive 语义幂等。
 */
export async function ensureParentDir(abs: string): Promise<void> {
  const parent = parentDirOf(abs)
  if (!parent) return
  await mkdir(parent, { recursive: true })
}

/**
 * 检查是否命中受保护路径。
 * v0.48.3（D241 / F5）：匹配前先过 normalizeForProtectedMatch —— PROTECTED_PATHS
 * 正则按 posix `/` 分隔建模，Windows 反斜杠绝对路径原样匹配恒 false（守卫恒假）。
 * posix 上归一化为原样直通（反斜杠是合法文件名字符，不盲替换）。
 */
export function isProtectedPath(abs: string): boolean {
  return PROTECTED_PATHS.some((re) => re.test(normalizeForProtectedMatch(abs)))
}

/** 动态获取 workspaceDir；测试环境可传 ctx.workspaceDir 避免加载 db.js */
export async function getWorkspaceDirFromCtx(ctx: FileToolContext): Promise<string> {
  if (ctx.workspaceDir) return ctx.workspaceDir
  const { getWorkspaceDir } = await import('../../store/db.js')
  return getWorkspaceDir()
}

/** 日志：生产环境用主 logger，测试环境退化到 console */
export async function logInfo(source: string, message: string, taskId?: string): Promise<void> {
  try {
    const { logger } = await import('../../system/logger.js')
    logger.info(source as LogSource, message, taskId)
  } catch {
    console.log(`[${source}]${taskId ? ` (${taskId})` : ''} ${message}`)
  }
}

export async function logError(source: string, message: string, taskId?: string): Promise<void> {
  try {
    const { logger } = await import('../../system/logger.js')
    logger.error(source as LogSource, message, taskId)
  } catch {
    console.error(`[${source}]${taskId ? ` (${taskId})` : ''} ${message}`)
  }
}

/** 与主 logger 一致的 source 类型（仅用于类型断言） */
type LogSource = 'Tool' | 'System' | 'Agent' | 'LLM'
