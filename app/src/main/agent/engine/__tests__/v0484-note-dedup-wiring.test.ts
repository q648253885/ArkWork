/* ============================================================
 * v0.48.4 接线契约 — D247 去重三处接线（W1/W2/W3）+ D248 复活两处联合（W4/W5）
 *
 * 依据：docs/versions/v0.48.4/04-system-design.md §一/§二（接线清单）
 *
 * 为什么用源码断言：F1 的修复面是「调用点存在 + 顺序正确」——纯函数单测
 * （TC-TND）证明算法对，但证明不了 loop/act 真的把它接上了；F2 的整单
 * 生效押在 diffPlan 与 plan-commit **两处判据一致**上（任一漏改 = 静默无效
 * 或整单失败）。注释剥离走唯一真源 stripComments（纪律㉒）。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs v0484-note-dedup-wiring
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripComments } from '@shared/utils/source-guard'

const read = (rel: string): string =>
  stripComments(readFileSync(new URL(rel, import.meta.url), 'utf-8'))

const POLICY = read('../turn-note-policy.ts')
const ACT = read('../act.ts')
const LOOP = read('../loop.ts')
const PLAN_DIFF = read('../../ledger/plan-diff.ts')
const OPS = read('../../ledger/ops.ts')

/* ---------------- F1（D247）：turn_note 同内容去重 ---------------- */

test('TC-V484-01 W1：loop 创建 run 作用域去重状态，并经 ActContext 同一引用下传', () => {
  assert.match(LOOP, /const noteDedup = createNoteDedupState\(\)/, 'run 作用域只建一次（跨迭代同一状态）')
  assert.match(ACT, /noteDedup\?:\s*NoteDedupState/, 'ActContext 必须有可选 noteDedup 字段')
  assert.match(LOOP, /noteDedup\s*[,}]/, 'actCtx 构造必须携带 noteDedup')
})

test('TC-V484-02 W2：act 的 turn_note 分支查重先于投递，且只记成功投递', () => {
  const turnNoteRegion = ACT.slice(ACT.indexOf("action.tool === 'turn_note'"))
  const checkAt = turnNoteRegion.indexOf('noteDedupCheck(')
  const emitAt = turnNoteRegion.indexOf('await emitTurnNote(')
  const recordAt = turnNoteRegion.indexOf('noteDedupRecord(')
  assert.ok(checkAt > 0, 'turn_note 分支必须调用 noteDedupCheck')
  assert.ok(emitAt > 0, 'turn_note 分支必须保留 emitTurnNote')
  assert.ok(checkAt < emitAt, '★ 去重判定必须先于投递（顺序颠倒 = 拦不住，D247 复发）')
  assert.ok(recordAt > emitAt, 'noteDedupRecord 只能出现在成功投递之后（被拒重复不入窗）')
  // 被拒路径：soft-fail 回执（引擎主动拦截语义），且不得有第二次 emitTurnNote
  const blockedRegion = turnNoteRegion.slice(checkAt, emitAt)
  assert.match(blockedRegion, /该结论已投递过/, '被拒回执必须引用最近一次内容')
  assert.match(blockedRegion, /task_complete/, '出路指引必须包含收尾出口（纪律⑩：不给「再投一次」的出路）')
  assert.match(blockedRegion, /ok:\s*false/, '被拒 = softFail（ok:false，供 W3 统计与前端 WARN 分级）')
})

test('TC-V484-03 W3/F3：note-policy 只统计执行成功的 turn_note（被拒重复不重置停滞计数）', () => {
  assert.match(
    LOOP,
    /calledNoteThisRound = actions\.some\(\(a,\s*i\) => a\.tool === 'turn_note' && actResults\[i\]\?\.ok === true\)/,
    '★ 不得退回 actions.some(tool) 形态 —— 那会把被去重拒绝的调用也算「有输出」',
  )
})

test('TC-V484-04 去重纯函数落位：窗口常量 / 保守归一化 / 只记成功投递', () => {
  assert.match(POLICY, /NOTE_DEDUP_WINDOW = 8/)
  assert.match(POLICY, /replace\(\/\\s\+\/g, ' '\)/, '归一化 = 连续空白折叠（保守，防误伤）')
  assert.doesNotMatch(POLICY, /toLowerCase\(\)/, '不得做大小写折叠（保守归一化契约，TC-TND-003）')
})

/* ---------------- F2（D248）：cancelled 复活通道（两处判据必须一致） ---------------- */

test('TC-V484-05 W4：diffPlan 拆支 —— cancelled 复活放行先于终态保护，且被保护终态必须 push warning', () => {
  const carveOut = PLAN_DIFF.indexOf("cur.status === 'cancelled' && !isLedgerTerminal(wanted)")
  const protect = PLAN_DIFF.indexOf('isLedgerTerminal(cur.status) && !isLedgerTerminal(wanted)')
  const warnAt = PLAN_DIFF.indexOf('不能直接改回进行中')
  assert.ok(carveOut > 0, '必须有 cancelled 复活特例支')
  assert.ok(protect > 0, '其余终态保护支必须保留（done/failed/skipped 不放行）')
  assert.ok(carveOut < protect, '★ 复活支必须在终态保护支之前（否则放行永远不可达）')
  assert.ok(warnAt > 0, 'F2a：被保护终态必须产生 warning（消除静默）')
  // 放行支不得把该项收进 protectedIds（复活不是保护）
  const carveRegion = PLAN_DIFF.slice(carveOut, protect)
  assert.doesNotMatch(carveRegion, /protectedHere = true/, '复活支不得置保护')
})

test('TC-V484-06 W5：plan-commit 复活分支与 W4 判据一致，走 reopen 式留痕', () => {
  const reviveAt = OPS.indexOf("it.status === 'cancelled' && !isLedgerTerminal(entry.status)")
  assert.ok(reviveAt > 0, 'plan-commit 必须有复活分支（判据与 W4 镜像：任一漏改 = 静默无效）')
  const reviveRegion = OPS.slice(reviveAt, reviveAt + 1200)
  assert.match(reviveRegion, /true,\s*changed,\s*true/, '复活必须走 setStatus force=true（保留 I1/I6 检查）')
  assert.match(reviveRegion, /op:\s*'reopen'/, '留痕必须用 reopen 算子语义')
  assert.match(reviveRegion, /from:\s*'cancelled'/, 'log 必须记 from=cancelled')
  assert.match(reviveRegion, /task_plan 恢复已取消项/, 'log 必须带人话理由（可追溯）')
  // 转换表必须保持死路（方案 B 的边界：复活只走 plan-commit 一条通道）
  assert.match(read('../../ledger/types.ts'), /cancelled:\s*\[\]/, '转换表 cancelled:[] 不得放开（方案 B 弃 A 的核心）')
})

test('TC-V484-07 W6：warnings 经 plan-commit 返回值透传（D214c 既有链路不加新通道）', () => {
  assert.match(OPS, /return warnings\.length > 0 \? \{ ok: true, changed, warnings \} : \{ ok: true, changed \}/)
  assert.match(read('../plan-commit-pipeline.ts'), /warnings:\s*res\.warnings/)
})
