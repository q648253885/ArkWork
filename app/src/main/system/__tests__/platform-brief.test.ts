/* ============================================================
 * v0.48.3 详测 — 运行环境简报（TC-WIN-007…010）
 *
 * 对应文档：docs/versions/v0.48.3/00-release-goal.md §三 F3 / W1
 *
 * 纯函数单测：platform 参数注入，mac 上密闭断言 win32 / darwin 文案。
 *
 * 运行（cwd=app）：
 *   node scripts/run-tests.mjs platform-brief
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { platformBrief } from '../platform-brief.js'

test('TC-WIN-007 platformBrief(win32)：OS/PowerShell/分隔符 + cmdlet 等价提示（v0.51.0 W10 改写）', () => {
  const text = platformBrief('win32')
  assert.ok(text, 'win32 必须产出简报')
  assert.ok(text!.includes('Windows'))
  assert.ok(text!.includes('PowerShell'))
  assert.ok(text!.includes('\\'))
  // cmdlet 等价表（v0.50.0：shell 宿主收敛到 PowerShell，简报同步改形态；v0.51.0 精简）
  assert.ok(text!.includes('`ls`→`Get-ChildItem`'))
  assert.ok(text!.includes('`cp`→`Copy-Item`'))
  assert.ok(text!.includes('`rm`→`Remove-Item`'))
  assert.ok(text!.includes('`which`→`Get-Command`'))
  // v0.51.0（D255 / W10）：写文件指引回归内置工具（反转 v0.50.0 Set-Content 推荐）
  assert.ok(text!.includes('file-reader / file-writer / file-editor'), '写文件指引改 file 工具')
  assert.ok(text!.includes('会被拦截'), '明示 shell 写文件会被守卫拦截')
  // 否定腿：v0.50.0 Set-Content 写入推荐不得回流
  assert.ok(!text!.includes('`echo >`'), 'Set-Content 写入推荐已移除')
  assert.ok(!text!.includes('写文件，自带 UTF-8'), 'Set-Content 写文件注释已移除')
  // 路径形态指引（D246 配套：引导用 / 分隔减少非法转义）
  assert.ok(text!.includes('src/main/x.ts'))
})

test('TC-WIN-008 platformBrief(darwin)：macOS 如实声明（两端同通道注入）', () => {
  const text = platformBrief('darwin')
  assert.ok(text!.includes('macOS'))
  assert.ok(text!.includes('sh -c'))
  assert.ok(text!.includes('/'))
})

test('TC-WIN-009 platformBrief(linux)：Linux 如实声明', () => {
  const text = platformBrief('linux')
  assert.ok(text!.includes('Linux'))
  assert.ok(text!.includes('sh -c'))
})

test('TC-WIN-010 platformBrief(未知平台)：返回 null（sections 层静默跳过）', () => {
  assert.equal(platformBrief('freebsd' as NodeJS.Platform), null)
})
