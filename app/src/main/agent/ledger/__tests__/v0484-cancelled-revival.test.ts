/* ============================================================
 * v0.48.4 详测 — cancelled 复活通道（D248，方案 B）
 *   TC-REV-001…005
 *
 * 依据：docs/versions/v0.48.4/04-system-design.md §二（F2/F2a/W4/W5）
 *       docs/versions/v0.48.4/00-release-goal.md A2/A3
 *
 * 说明：设计文档测试计划里的载体组名写作「TC-LN（扩）」，但 TC-LN-001..044
 * 已被 llm/llm-normalize.test.ts 占用（组号全仓唯一），本套改用 TC-REV。
 *
 * 走**真账本 + 真文件**（与 v039 reopen 组同一手法）：复活的价值全在
 * "数据真的变成那个形状 + log 真的留下 from/to/by"，源码断言测不出这些。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs v0484-cancelled-revival
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const { setWorkspaceDir } = await import('../../../store/db.js')
const { resetTaskCollection, createTask } = await import('../../../store/tasks.js')

const WORKSPACE = mkdtempSync(join(tmpdir(), 'arkwork-v0484-revival-'))
setWorkspaceDir(WORKSPACE)
resetTaskCollection()

const { ensureLedger, loadLedger, mutate } = await import('../index.js')
const { diffPlan } = await import('../plan-diff.js')

/* ---------------- 夹具 ---------------- */

function mkTask(text: string): Promise<{ id: string }> {
  return createTask({
    title: 'v0484 fixture',
    text,
    agentId: 'default',
    modelId: 'm1',
  })
}

/** 用 diffPlan 算 layout 后提交（等价于 task_plan 的落库核心；不经过 engine 层） */
async function commit(taskId: string, draft: Array<{ text: string; status: string; note?: string }>) {
  const l = await loadLedger(taskId)
  assert.ok(l, '账本应存在')
  const { layout, changed, warnings, summary, ops } = diffPlan({ current: l.items, draft: draft as never })
  const res = await mutate(
    taskId,
    { kind: 'plan-commit', layout, reason: '继续执行：用户要求恢复在途工作', source: 'task-plan' },
    { actor: 'test' },
  )
  return { res, changed, warnings, summary, ops, layout }
}

/** 建账 + 提交初始清单 + 把指定下标项打到 cancelled（模拟中断后取消） */
async function seedWithCancelled(texts: string[], cancelledIdx: number[]) {
  const t = (await mkTask(texts[0] ?? 'v0484')) as { id: string }
  await ensureLedger(t as never, { seedFromPlanItems: false })
  const first = await commit(t.id, texts.map((s) => ({ text: s, status: 'doing' })))
  assert.equal(first.res.ok, true, `初始提交应成功：${JSON.stringify(first.res)}`)
  const l = (await loadLedger(t.id))!
  for (const i of cancelledIdx) {
    const r = await mutate(t.id, { kind: 'set-status', itemId: l.items[i]!.id, to: 'cancelled', source: 'test' }, { actor: 'test' })
    assert.equal(r.ok, true)
  }
  return t
}

/* ================= TC-REV：cancelled 复活（方案 B） ================= */

test('TC-REV-001 ★ 复活真落库：cancelled → todo(pending)，reopen 式 log 留痕（from/to/by/reason）', async () => {
  const t = await seedWithCancelled(['调研方案'], [0])
  assert.equal((await loadLedger(t.id))!.items[0]!.status, 'cancelled')

  // 用户说「继续执行」→ 模型经 task_plan 把该项提交为 todo（对外 5 态）
  const r = await commit(t.id, [{ text: '调研方案', status: 'todo' }])
  assert.equal(r.res.ok, true, `复活提交应成功：${JSON.stringify(r.res)}`)
  assert.equal(r.changed, 1, '回执计「状态更新」（changed 含复活项）')
  assert.match(r.summary, /恢复 1 项/, '★ 摘要单独计「恢复」，不混进「状态更新」')

  const after = (await loadLedger(t.id))!
  assert.equal(after.items[0]!.status, 'pending', '★ cancelled → pending：复活生效（此前被转换表静默拦截）')
  assert.equal(after.items[0]!.completedAt, undefined, '复活 = 「已完成」事实一并回退')
  // reopen 式留痕：setStatus 落 set-status log + 复活分支追加 reopen log
  const reopenEntry = after.log.find((e) => e.op === 'reopen' && e.itemId === after.items[0]!.id)
  assert.ok(reopenEntry, '★ 必须有 reopen 留痕（复活不可追溯等于没有 I8 保护）')
  assert.equal(reopenEntry!.from, 'cancelled')
  assert.equal(reopenEntry!.to, 'pending')
  assert.equal(reopenEntry!.by, 'task-plan')
  assert.match(reopenEntry!.note ?? '', /恢复已取消项/)
})

test('TC-REV-002 复活到 doing(running)：attempts+1、startedAt 刷新（reopen 同款 attempt 语义）', async () => {
  const t = await seedWithCancelled(['写代码'], [0])
  const before = (await loadLedger(t.id))!.items[0]!
  const attemptsBefore = before.attempts

  const r = await commit(t.id, [{ text: '写代码', status: 'doing' }])
  assert.equal(r.res.ok, true, `复活到 doing 应成功：${JSON.stringify(r.res)}`)
  const l = (await loadLedger(t.id))!
  assert.equal(l.items[0]!.status, 'running')
  assert.equal(l.items[0]!.attempts, attemptsBefore + 1, '复活到 running 的 attempt 处理与 reopen 同款')
  assert.ok(l.items[0]!.startedAt, '复活到 running 必须刷新 startedAt')
  assert.equal(l.items[0]!.completedAt, undefined)
})

test('TC-REV-003 I1 不因复活通道放水：复活为 doing 撞上在跑项 → 整单拒绝 + 人话报错（不静默）', async () => {
  // 账本：A=cancelled（复活目标），B=running（在跑项）
  const t = await seedWithCancelled(['甲项', '乙项'], [0])
  const l0 = (await loadLedger(t.id))!
  await mutate(t.id, { kind: 'set-status', itemId: l0.items[1]!.id, to: 'running', source: 'test' }, { actor: 'test' })

  // 模型提交：甲项 doing（复活）、乙项 todo（running→pending 被转换表保护，保持 running）
  // → 落库时甲项先复活成 running，撞上乙项的 running → I1 拒整单
  const r = await commit(t.id, [
    { text: '甲项', status: 'doing' },
    { text: '乙项', status: 'todo' },
  ])
  assert.equal(r.res.ok, false, '★ 已有一项 running 时复活第二项为 doing 必须被拒')
  assert.match(r.res.error?.message ?? '', /已有一项在执行/)
  const l1 = (await loadLedger(t.id))!
  assert.equal(l1.items[0]!.status, 'cancelled', '被拒后复活目标不得落盘')
  assert.equal(l1.items[1]!.status, 'running', '在跑项不受影响')
})

test('TC-REV-004 F2a 反向：done/skipped 项提交非终态 → diff 层保护 + warning 进回执（不再静默）', async () => {
  const t = await seedWithCancelled(['已完成项', '跳过项'], [])
  const l0 = (await loadLedger(t.id))!
  await mutate(t.id, { kind: 'set-status', itemId: l0.items[0]!.id, to: 'done', source: 'test' }, { actor: 'test' })
  await mutate(t.id, { kind: 'set-status', itemId: l0.items[1]!.id, to: 'skipped', source: 'test' }, { actor: 'test' })

  // 模型把 done/skipped 项提交回 todo → diffPlan 保护（不产生 status op），但必须带 warning
  const r = await commit(t.id, [{ text: '已完成项', status: 'todo' }, { text: '跳过项', status: 'todo' }])
  assert.equal(r.res.ok, true, '保护 = 忽略该状态变化，不是整单拒绝')
  assert.equal(r.changed, 0, 'done/skipped 不得被复活（I8 维持；重做语义 = reopen 或新项）')
  assert.equal(r.warnings.length, 2, '★ 每个被保护的终态项都必须有一条 warning（D248 现场另一半：静默）')
  assert.match(r.warnings[0]!, /已完成项/)
  assert.match(r.warnings[0]!, /不能直接改回进行中/)
  assert.match(r.warnings[1]!, /已跳过/)
  const l1 = (await loadLedger(t.id))!
  assert.equal(l1.items[0]!.status, 'done')
  assert.equal(l1.items[1]!.status, 'skipped')
})

test('TC-REV-005 纯 diff 面：复活不进 protectedIds；未提及的 cancelled 项保持且受消失保护', async () => {
  const t = await seedWithCancelled(['甲项', '乙项'], [0, 1])
  const l0 = (await loadLedger(t.id))!

  // 只复活甲项；乙项未提及 → 保持 cancelled（③ 终态消失保护）
  const d = diffPlan({
    current: l0.items,
    draft: [{ text: '甲项', status: 'todo' }] as never,
  })
  const statusOps = d.ops.filter((o) => o.kind === 'status')
  assert.equal(statusOps.length, 1, '只有复活项产生 status op')
  assert.deepEqual([statusOps[0]!.from, statusOps[0]!.to], ['cancelled', 'pending'])
  assert.equal(d.protectedIds.includes(l0.items[0]!.id), false, '★ 复活项不进 protectedIds（它不是被保护，是被放行）')
  assert.ok(d.protectedIds.includes(l0.items[1]!.id), '未提及的 cancelled 项仍受消失保护')
  assert.match(d.summary, /恢复 1 项/)

  // 落库验证：乙项保持 cancelled、不被 drop
  const r = await commit(t.id, [{ text: '甲项', status: 'todo' }])
  assert.equal(r.res.ok, true)
  const l1 = (await loadLedger(t.id))!
  assert.equal(l1.items[0]!.status, 'pending', '被提及的 cancelled 项复活')
  assert.ok(l1.items.some((it) => it.id === l0.items[1]!.id && it.status === 'cancelled'), '未提及的 cancelled 项保持 cancelled（终态项不允许从清单消失）')
})
