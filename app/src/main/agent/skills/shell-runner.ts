/* ============================================================
 * ArkWork — Builtin Skill: shell-runner（跨平台 shell 选择单一事实源）
 * v0.50.0（F1/F2）：Windows 上文件写入缺陷重灾区（Node fs 直写 + cmd hack 组合：
 * 杀毒/索引器/OneDrive 持锁、代码页、反斜杠转义、路径守卫）。业界成熟 agent
 * （Claude Code / OpenCode）的 shell 工具都按平台选择宿主 shell —— Windows 用
 * PowerShell 而非 cmd。本文件是「平台 → spawn 程序与参数」的唯一权威：
 *  - posix：sh -c，逐字节不变（D234 后契约，mac/linux 行为零变更）
 *  - win32：优先 pwsh（PowerShell 7+），探测失败（ENOENT）回退 powershell.exe
 *    （Windows 5.1 系统自带，回退底线）；进程级缓存探测结果。
 *
 * PowerShell 包装契约（见 docs/versions/v0.50.0/04-system-design.md §2.1）：
 *  - 前缀：$ErrorActionPreference='Stop'（非终止错误升级终止）+
 *          [Console]::OutputEncoding=UTF8（取代 chcp 65001 hack）
 *  - 后缀：$LASTEXITCODE 退出码映射（PowerShell -Command 对原生 exe 默认吞退出码）
 *  - -NoProfile：不加载用户 profile（防启动慢/防副作用）
 *  - -NonInteractive：绝不弹交互提示挂死管道
 * ============================================================ */
import { spawnSync } from 'node:child_process'

export interface ShellInvocation {
  /** spawn 程序：'sh' | 'pwsh' | 'powershell' */
  program: string
  /** spawn 参数（含包装后的命令） */
  args: string[]
  /** shell 类别（决定输出解码假设与进程树击杀策略） */
  shellKind: 'posix' | 'powershell'
}

/** PowerShell 包装前缀：错误升级终止 + 输出编码 UTF-8 */
const PS_PREFIX =
  `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; `
/** PowerShell 包装后缀：原生命令退出码映射 */
const PS_SUFFIX = `; if ($LASTEXITCODE -is [int]) { exit $LASTEXITCODE }`

export function wrapPowerShellCommand(command: string): string {
  return PS_PREFIX + command + PS_SUFFIX
}

/**
 * pwsh（PowerShell 7+）可用性探测，进程级缓存。
 * 探测方式：spawnSync('pwsh', [...])，error 存在（ENOENT 等）→ 不可用。
 * 仅在 win32 平台调用；失败即回退 powershell.exe（5.1 系统自带）。
 */
let pwshCache: boolean | null = null
export function isPwshAvailableSync(): boolean {
  if (pwshCache !== null) return pwshCache
  try {
    const res = spawnSync(
      'pwsh',
      ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'],
      { timeout: 10_000, windowsHide: true },
    )
    pwshCache = !res.error
  } catch {
    pwshCache = false
  }
  return pwshCache
}

/** 测试钩子：重置 pwsh 探测缓存（仅测试使用） */
export function resetPwshCacheForTest(): void {
  pwshCache = null
}

/**
 * 平台 → ShellInvocation 唯一权威。
 * @param platform NodeJS.Platform（注入以便纯函数测试）
 * @param command 原始命令字符串
 * @param opts.pwshAvailable 注入 pwsh 可用性（纯函数测试用）；缺省时 win32 实际探测
 */
export function resolveShellInvocation(
  platform: NodeJS.Platform,
  command: string,
  opts?: { pwshAvailable?: boolean },
): ShellInvocation {
  if (platform !== 'win32') {
    // posix 契约：逐字节不变 —— sh -c <command>，无任何包装
    return { program: 'sh', args: ['-c', command], shellKind: 'posix' }
  }
  const usePwsh = opts?.pwshAvailable ?? isPwshAvailableSync()
  const program = usePwsh ? 'pwsh' : 'powershell'
  return {
    program,
    args: [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      wrapPowerShellCommand(command),
    ],
    shellKind: 'powershell',
  }
}
