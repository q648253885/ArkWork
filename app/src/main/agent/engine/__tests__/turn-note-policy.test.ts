/* ============================================================
 * v0.38.0 详测 — 阶段结论投递策略（TC-NOTE-001…008）
 *
 * 对应文档：docs/versions/v0.38.0/04-system-design.md §6.5、03-interaction.md §三
 *
 * 为什么这组用例重要（用户原话）：
 *   「现在的内容思考 8 次，然后直接得出最终结果了，应该思考几次后，得出一个结论
 *     或者要做的事情，在交互区显示，然后再继续下一个小任务的思考和处理。」
 *   —— 这正是本模块要治的病：过程零输出。故用例必须同时钉住两件事：
 *     ① **节奏**（几轮该出一次结论）；② **不刷屏**（注入了就清账）。
 *
 * 硬规则：纯函数、叶子模块。本组不碰 IO。
 *
 * 运行（cwd=app）：
 *   ./node_modules/.bin/tsx --test src/main/agent/engine/__tests__/turn-note-policy.test.ts
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceNotePolicy,
  buildPlanCommitNote,
  createNotePolicyState,
  MAX_ROUNDS_WITHOUT_NOTE,
  // v0.48.4（D247）：同内容去重
  createNoteDedupState,
  normalizeNoteSig,
  noteDedupCheck,
  noteDedupRecord,
  NOTE_DEDUP_WINDOW,
} from '../turn-note-policy.js'
import type { NotePolicyState } from '../turn-note-policy.js'
import type { PlanDiffResult } from '../../ledger/plan-diff.js'
import type { LedgerItemStatus } from '../../ledger/types.js'

/** 最小 PlanDiffResult 夹具 */
function diff(ops: PlanDiffResult['ops'], changed = ops.length): PlanDiffResult {
  return { ops, layout: [], changed, protectedIds: [], warnings: [], summary: '' }
}

function statusOp(text: string, to: LedgerItemStatus) {
  return { kind: 'status' as const, itemId: 'i1', text, from: 'pending' as LedgerItemStatus, to }
}

/* ============================================================
 * 一、节流节奏
 * ============================================================ */

test('TC-NOTE-001 初始状态为 0，且常量真源为 4（改动常量必须同步本用例）', () => {
  assert.equal(createNotePolicyState().roundsSinceNote, 0)
  assert.equal(MAX_ROUNDS_WITHOUT_NOTE, 4)
})

test('TC-NOTE-002 本轮提交了计划 → 计数归零、不注入', () => {
  const s: NotePolicyState = { roundsSinceNote: 3 }
  const r = advanceNotePolicy(s, { plan: true, note: false })
  assert.equal(r.inject, false, '模型已经动过手（提交计划）就不该再被催')
  assert.equal(r.state.roundsSinceNote, 0)
})

test('TC-NOTE-003 本轮投递了结论 → 计数归零、不注入', () => {
  const s: NotePolicyState = { roundsSinceNote: 3 }
  const r = advanceNotePolicy(s, { plan: false, note: true })
  assert.equal(r.inject, false)
  assert.equal(r.state.roundsSinceNote, 0)
})

test('TC-NOTE-004 连续 1~3 轮无输出 → 不注入（不能每轮都打扰）', () => {
  let s = createNotePolicyState()
  for (let i = 1; i <= MAX_ROUNDS_WITHOUT_NOTE - 1; i++) {
    const r = advanceNotePolicy(s, { plan: false, note: false })
    assert.equal(r.inject, false, `第 ${i} 轮不该注入`)
    assert.equal(r.state.roundsSinceNote, i)
    s = r.state
  }
})

test('TC-NOTE-005 ★ 第 4 轮无输出 → 恰好注入一次，且计数随即归零（防刷屏）', () => {
  let s = createNotePolicyState()
  const decisions: boolean[] = []
  for (let i = 0; i < MAX_ROUNDS_WITHOUT_NOTE; i++) {
    const r = advanceNotePolicy(s, { plan: false, note: false })
    decisions.push(r.inject)
    s = r.state
  }
  assert.deepEqual(decisions, [false, false, false, true], '前 3 轮静默、第 4 轮催一次')
  assert.equal(s.roundsSinceNote, 0, '注入后必须清账 —— 否则会变成"从此每轮都催"')
})

test('TC-NOTE-006 注入后重新起算：再静默 3 轮才会再次注入（节奏稳定，不退化）', () => {
  let s = createNotePolicyState()
  for (let i = 0; i < MAX_ROUNDS_WITHOUT_NOTE; i++) s = advanceNotePolicy(s, { plan: false, note: false }).state
  assert.equal(s.roundsSinceNote, 0)

  const again: boolean[] = []
  for (let i = 0; i < MAX_ROUNDS_WITHOUT_NOTE; i++) {
    const r = advanceNotePolicy(s, { plan: false, note: false })
    again.push(r.inject)
    s = r.state
  }
  assert.deepEqual(again, [false, false, false, true])
})

test('TC-NOTE-007 纯函数：不改动入参对象本身', () => {
  const s: NotePolicyState = { roundsSinceNote: 1 }
  advanceNotePolicy(s, { plan: false, note: false })
  assert.equal(s.roundsSinceNote, 1, '入参必须保持不变（调用方靠回写返回值推进）')
})

/* ============================================================
 * 二、自动结论文案（由计划差异生成）
 * ============================================================ */

test('TC-NOTE-008 只有"有项转为 done"才自动出结论；其余情况静默', () => {
  // ① 无变化 → 不投（changed 0 是"已检视"，不是"有进展要汇报"）
  assert.equal(buildPlanCommitNote(diff([], 0)), null)

  // ② 只新增 / 只改 doing → 不投（过程细节，清单面板可见）
  assert.equal(
    buildPlanCommitNote(diff([{ kind: 'create', text: '新项', to: 'pending' }])),
    null,
  )
  assert.equal(buildPlanCommitNote(diff([statusOp('A', 'running')])), null)

  // ③ 有 done 转移 → 投，且文案含项名
  const withDone = buildPlanCommitNote(diff([statusOp('实现投影层', 'done')]))
  assert.ok(withDone)
  assert.match(withDone, /已完成/)
  assert.match(withDone, /实现投影层/)

  // ④ 带 nextDoingText → 追加"接下来…"，让用户知道下一步
  const withNext = buildPlanCommitNote(diff([statusOp('实现投影层', 'done')]), '跑全量测试')
  assert.ok(withNext)
  assert.match(withNext, /接下来/)
  assert.match(withNext, /跑全量测试/)

  // ⑤ 结论是人话：不含内部状态名
  assert.doesNotMatch(withNext, /pending|running|done\b|status/)
})

/* ============================================================
 * 三、v0.48.4（D247）—— turn_note 同内容去重（TC-TND-001…006）
 *
 * 现场：结论不写 L1（刻意设计「输出不是输入」），模型每轮重新产出相同结论，
 * turn_note 反复投递同一句话刷屏（续聊后依然复现）。
 * 语义：run 作用域、只记成功投递、保守归一化（trim + 空白折叠）。
 * ============================================================ */

test('TC-TND-001 常量真源 NOTE_DEDUP_WINDOW=8；初始状态空窗零连击', () => {
  assert.equal(NOTE_DEDUP_WINDOW, 8, '改动常量必须同步本用例与设计文档')
  const s = createNoteDedupState()
  assert.deepEqual(s.sigs, [])
  assert.equal(s.dupStreak, 0)
})

test('TC-TND-002 未命中放行、命中拦下并给出最近一次内容', () => {
  const s = createNoteDedupState()
  noteDedupRecord(s, '已确认方案 A，接下来写实现。')
  assert.equal(noteDedupCheck(s, '换一个思路重新调研。').dup, false, '不同内容必须放行')
  const hit = noteDedupCheck(s, '已确认方案 A，接下来写实现。')
  assert.equal(hit.dup, true, '窗口内同内容 = dup（D247 刷屏的判定核心）')
  assert.equal(hit.lastText, '已确认方案 A，接下来写实现。', '回执要能引用最近一次投递（出路的对照物）')
  assert.equal(noteDedupCheck(s, '').dup, false, '空文本不参与判定（act 层已有非空校验，这里防御性放行）')
})

test('TC-TND-003 保守归一化：空白差异算重复；大小写/标点差异算不同（防误伤）', () => {
  const s = createNoteDedupState()
  noteDedupRecord(s, '  已完成  冒烟测试，\n 全绿。  ')
  assert.equal(noteDedupCheck(s, '已完成 冒烟测试， 全绿。').dup, true, 'trim + 连续空白折叠后相同 = dup')
  assert.equal(normalizeNoteSig('a  b\t\nc'), 'a b c')
  assert.equal(noteDedupCheck(s, '已完成冒烟测试全绿').dup, false, '内容不同的结论不得因去重被吞（误伤 = 用户丢信息）')
})

test('TC-TND-004 窗口滚动：第 9 条入窗后第 1 条出窗（出窗内容允许再次投递）', () => {
  const s = createNoteDedupState()
  for (let i = 1; i <= NOTE_DEDUP_WINDOW; i++) noteDedupRecord(s, `结论 ${i}`)
  assert.equal(noteDedupCheck(s, '结论 1').dup, true, '窗口内（第 1 条仍近邻）→ dup')
  noteDedupRecord(s, '结论 9')
  assert.equal(s.sigs.length, NOTE_DEDUP_WINDOW, '窗口恒为 8')
  assert.equal(noteDedupCheck(s, '结论 1').dup, false, '★ 第 1 条已滚出窗口 → 允许再次投递（限流而非永久禁言）')
  assert.equal(noteDedupCheck(s, '结论 2').dup, true)
})

test('TC-TND-005 被拒重复不入窗：dupStreak 连击递增、record 清零（W3 的数据基础）', () => {
  const s = createNoteDedupState()
  noteDedupRecord(s, '同一条结论')
  // 模拟 act 侧被拒路径：check 命中 → 只递增 dupStreak，不调用 record
  for (let i = 1; i <= 3; i++) {
    const hit = noteDedupCheck(s, '同一条结论')
    assert.equal(hit.dup, true)
    s.dupStreak = i
  }
  assert.equal(s.dupStreak, 3, '连续被拒次数供观测/日志（W3 据此不重置 note-policy 停滞计数）')
  assert.equal(s.sigs.length, 1, '★ 被拒重复不得入窗（否则窗口被同一句话灌满，限流失真）')
  // 成功投递新内容 → streak 清零
  noteDedupRecord(s, '新的阶段性结论')
  assert.equal(s.dupStreak, 0)
})

test('TC-TND-006 record 空文本防御：不入窗、不清 streak（纯函数不抛错）', () => {
  const s = createNoteDedupState()
  s.dupStreak = 2
  noteDedupRecord(s, '   ')
  assert.deepEqual(s.sigs, [])
  assert.equal(s.dupStreak, 2)
})
