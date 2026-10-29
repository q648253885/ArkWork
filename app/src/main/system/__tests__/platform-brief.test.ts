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

test('TC-WIN-007 platformBrief(win32)：OS/shell/分隔符 + Unix 命令等价提示', () => {
  const text = platformBrief('win32')
  assert.ok(text, 'win32 必须产出简报')
  assert.ok(text!.includes('Windows'))
  assert.ok(text!.includes('cmd'))
  assert.ok(text!.includes('\\'))
  // 等价提示四件套（D236：模型照发 ls/cat/grep/which 的主要止血点）
  assert.ok(text!.includes('`ls`→`dir`'))
  assert.ok(text!.includes('`cat`→`type`'))
  assert.ok(text!.includes('`grep`→`findstr`'))
  assert.ok(text!.includes('`which`→`where`'))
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
