/* ============================================================
 * v0.50.0 详测 — shell-runner 跨平台选择（TC-SHELL-001…008 + TC-GUARD-001…004）
 *
 * 对应文档：docs/versions/v0.50.0/04-system-design.md §2.1 + §三 W1/W2
 *
 * 纯函数矩阵（platform + pwshAvailable 注入）：mac 上密闭断言 win32 / posix
 * 两种形态。TC-SHELL-012（mac 行为零变更反向核验）钉死 posix 分支逐字节不变。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs shell-runner
 * ============================================================ */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  resolveShellInvocation,
  wrapPowerShellCommand,
  isPwshAvailableSync,
  resetPwshCacheForTest,
} from '../shell-runner.js'

const RUNNER_SRC = readFileSync(
  fileURLToPath(new URL('../shell-runner.ts', import.meta.url)),
  'utf-8',
)

describe('TC-SHELL posix 分支（mac 行为零变更，逐字节契约 TC-SHELL-008）', () => {
  test('TC-SHELL-008 darwin：sh -c 原样，无任何包装', () => {
    const inv = resolveShellInvocation('darwin', 'ls -la && npm test')
    assert.equal(inv.program, 'sh')
    assert.deepEqual(inv.args, ['-c', 'ls -la && npm test'])
    assert.equal(inv.shellKind, 'posix')
  })

  test('TC-SHELL-008 linux：sh -c 原样（与 darwin 同契约）', () => {
    const inv = resolveShellInvocation('linux', 'echo hi | grep hi')
    assert.equal(inv.program, 'sh')
    assert.deepEqual(inv.args, ['-c', 'echo hi | grep hi'])
    assert.equal(inv.shellKind, 'posix')
  })

  test('TC-SHELL-008 反向核验：posix 分支源码不得含 PowerShell 包装痕迹', () => {
    // resolveShellInvocation 的 posix return 必须是单行三元之外的独立分支且无拼接
    const m = RUNNER_SRC.match(/if \(platform !== 'win32'\) \{([\s\S]*?)return \{ program: 'sh'/)
    assert.ok(m, 'posix 分支必须先于 win32 判定')
    const branch = m![1]!
    assert.doesNotMatch(branch, /NoProfile|ExecutionPolicy|OutputEncoding/, 'posix 分支不得引入 PowerShell 包装')
  })
})

describe('TC-SHELL win32 PowerShell 包装契约', () => {
  test('TC-SHELL-001 pwsh 可用：program=pwsh + 五段 spawn 旗标', () => {
    const inv = resolveShellInvocation('win32', 'Get-Content a.txt', { pwshAvailable: true })
    assert.equal(inv.program, 'pwsh')
    assert.equal(inv.shellKind, 'powershell')
    assert.deepEqual(inv.args.slice(0, 5), [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
    ])
    assert.equal(inv.args.length, 6)
  })

  test('TC-SHELL-002 pwsh 不可用：回退 powershell.exe（5.1 系统自带底线）', () => {
    const inv = resolveShellInvocation('win32', 'dir', { pwshAvailable: false })
    assert.equal(inv.program, 'powershell')
    assert.equal(inv.shellKind, 'powershell')
    assert.equal(inv.args[0], '-NoProfile')
  })

  test('TC-SHELL-004 包装前缀：$ErrorActionPreference=Stop + UTF-8 输出编码', () => {
    const wrapped = wrapPowerShellCommand('node build.js')
    assert.ok(wrapped.startsWith("$ErrorActionPreference='Stop'; "), '前缀第一段：错误升级终止')
    assert.ok(
      wrapped.includes("[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; "),
      '前缀第二段：UTF-8 流编码（取代 chcp 65001）',
    )
    assert.ok(wrapped.includes('node build.js'), '原命令完整保留')
  })

  test('TC-SHELL-005 包装后缀：$LASTEXITCODE 退出码映射', () => {
    const wrapped = wrapPowerShellCommand('npm run build')
    assert.ok(
      wrapped.endsWith("; if ($LASTEXITCODE -is [int]) { exit $LASTEXITCODE }"),
      '后缀：原生命令退出码映射（PowerShell -Command 默认吞退出码）',
    )
  })

  test('TC-SHELL-006 命令含单引号/分号/管道时原样透传（无二次转义损伤）', () => {
    const cmd = `Set-Content 'a b.txt' 'x;y|z'`
    const inv = resolveShellInvocation('win32', cmd, { pwshAvailable: true })
    assert.equal(inv.args[5], wrapPowerShellCommand(cmd))
    assert.ok(inv.args[5].includes(cmd), '命令逐字节保留在包装串内')
  })

  test('TC-SHELL-007 opts 注入优先：pwshAvailable 显式传入时不做实际探测', () => {
    // 显式注入 false → 直接 powershell，不触发 spawnSync
    const inv = resolveShellInvocation('win32', 'dir', { pwshAvailable: false })
    assert.equal(inv.program, 'powershell')
  })
})

describe('TC-SHELL pwsh 探测缓存', () => {
  test('TC-SHELL-003 探测函数存在且进程级缓存（两次调用同值）', () => {
    resetPwshCacheForTest()
    const a = isPwshAvailableSync()
    const b = isPwshAvailableSync()
    assert.equal(typeof a, 'boolean')
    assert.equal(a, b, '进程级缓存：两次探测结果一致')
    resetPwshCacheForTest()
  })

  test('TC-SHELL-003 反向核验：回退实现基于 res.error（ENOENT → false）', () => {
    assert.match(RUNNER_SRC, /!res\.error/, '探测失败判定必须是 spawnSync error（ENOENT 等）')
    assert.match(RUNNER_SRC, /pwshCache/, '必须进程级缓存')
  })
})

describe('TC-GUARD shell 文件操作重定向守卫（v0.50.0 语义更新）', () => {
  test('TC-GUARD-001 读类重定向保留：cat/type → file-reader（行为测试）', async () => {
    const { shell } = await import('../shell.js')
    const ctx = { taskId: 'T-test', signal: new AbortController().signal, workspaceDir: '/tmp/ark-guard' }
    await assert.rejects(
      () => shell({ command: 'cat src/main/foo.ts' } as never, ctx as never),
      /file-reader/,
      'cat 必须被守卫引导到 file-reader',
    )
    await assert.rejects(
      () => shell({ command: 'type src/main/foo.ts' } as never, ctx as never),
      /file-reader/,
      'Windows type 同语义引导',
    )
  })

  test('TC-GUARD-002 读类重定向保留：grep/findstr → grep-search、find → glob-search', async () => {
    const { shell } = await import('../shell.js')
    const ctx = { taskId: 'T-test', signal: new AbortController().signal, workspaceDir: '/tmp/ark-guard' }
    await assert.rejects(() => shell({ command: 'grep TODO src' } as never, ctx as never), /grep-search/)
    await assert.rejects(() => shell({ command: 'findstr TODO src' } as never, ctx as never), /grep-search/)
    await assert.rejects(() => shell({ command: 'find . -name "*.ts"' } as never, ctx as never), /glob-search/)
  })

  test('TC-GUARD-003 写类重定向退役：sed/awk 不再被拦（写入统一走 shell）', async () => {
    // 守卫只做"工具替换提示"，sed/awk 现在属于合法 shell 写入路径 —— 不应命中守卫。
    // 直接用源码契约钉死（真正执行 sed 会走实际进程，mac 行为另行由权限分级覆盖）。
    const shellSrc = readFileSync(fileURLToPath(new URL('../shell.ts', import.meta.url)), 'utf-8')
    assert.doesNotMatch(
      shellSrc,
      /case 'sed'/,
      'sed 写类重定向守卫必须退役（写入统一走 shell）',
    )
    assert.doesNotMatch(
      shellSrc,
      /case 'awk'/,
      'awk 写类重定向守卫必须退役',
    )
    assert.doesNotMatch(
      shellSrc,
      /file-writer|file-editor/,
      '守卫文案不得再引用已退役工具',
    )
  })

  test('TC-GUARD-004 读类重定向文案不引用已退役工具（源码契约）', () => {
    const shellSrc = readFileSync(fileURLToPath(new URL('../shell.ts', import.meta.url)), 'utf-8')
    // 守卫的替代建议只指向活工具
    const guardFn = shellSrc.slice(shellSrc.indexOf('function detectShellFileOp'))
    assert.match(guardFn, /file-reader/, '读类守卫仍指向 file-reader')
    assert.match(guardFn, /grep-search/, '读类守卫仍指向 grep-search')
    assert.match(guardFn, /glob-search/, '读类守卫仍指向 glob-search')
    assert.doesNotMatch(guardFn, /file-writer|file-editor/, '不得指向退役工具')
  })
})
