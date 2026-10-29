/* ============================================================
 * v0.48.3 详测 — prompt sections 运行环境段接线契约（TC-WIN-011）
 *
 * 对应文档：docs/versions/v0.48.3/00-release-goal.md §三 F3 / W1
 * 纪律⑭：接线类必须有契约用例 —— 断言「段存在 + 顺序正确（紧邻
 * workspaceContext）+ build 产出非空」。
 *
 * 与 contract.test.ts 的区别：那个文件 beforeEach 会 reset 注册表且
 * 只测 contract.js 机制本身；本文件**真实加载 sections.js**（模块加载
 * 即注册全部基础段）断言 W1 接线。node:test 每文件独立子进程，互不污染。
 *
 * 运行（cwd=app）：
 *   node scripts/run-tests.mjs sections-wiring-win
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import '../sections.js' // 模块加载即注册（接线本体）
import { getRegisteredPromptSections } from '../contract.js'
import { platformBrief } from '../../../system/platform-brief.js'
import type { SystemPromptContext } from '../../prompt-assembly.js'

function makeCtx(): SystemPromptContext {
  return {
    agent: { id: '@t', name: 't' } as SystemPromptContext['agent'],
    workspaceDir: '/tmp/ws',
  }
}

test('TC-WIN-011 W1 接线契约：platform-brief 段已注册且 order 紧邻 workspaceContext', async () => {
  const list = getRegisteredPromptSections()
  const ids = list.map((c) => c.id)
  assert.ok(ids.includes('platform-brief'), 'platform-brief 段必须注册进 sections')
  const pb = list.find((c) => c.id === 'platform-brief')
  const ws = list.find((c) => c.id === 'workspace-context')
  const core = list.find((c) => c.id === 'core-rules')
  assert.ok(ws && core, 'workspace-context / core-rules 既有段不得被本次改动破坏')
  // 顺序契约：workspaceContext(-100) < platformBrief < coreRules(0)
  assert.ok(
    pb!.order > ws.order && pb!.order < core.order,
    `platform-brief(${pb!.order}) 必须在 workspace-context(${ws.order}) 之后、core-rules(${core.order}) 之前`,
  )
  // build 真实产出（当前测试进程为 darwin/macOS；win32 文案由 TC-WIN-007 钉死）
  const text = await pb!.build(makeCtx())
  assert.ok(text && text.includes(platformBrief() ?? '\u0000'), 'build 产出必须与 platformBrief() 单一事实源一致')
  assert.ok(text!.length > 0)
})
