/**
 * ArkWork — 任务清单三层分区判据（v0.49.0 · F-B2/F-B3）
 *
 * 依据：docs/versions/v0.49.0/03-interaction.md §一 / 04-system-design.md §二
 *
 * 背景：v0.43.0 的「本轮任务 / 全部任务」两 Tab 依赖 `buildRoundIndex` 的
 * 「id 直查 → T-NN 序号兜底 → 无法归属归历史」三档判据 —— 账本 replan 后图镜像
 * 断链时大量行落入第三档，默认 Tab「本轮任务」呈现为空/缺行（用户感知「功能坏了」）。
 * 用户裁决（v0.49.0）：去掉两 Tab，只保留一份任务清单，按状态分三层纵向分区
 * （上=待执行 / 中=正在执行 / 下=已完成），每行带分区内序号。
 *
 * 单一事实源纪律（纪律⑦）：
 *  - 成员状态集合以 `NODE_STATUSES` 全枚举（11 态）为完备性前提，用例表驱动遍历全体；
 *  - 未知状态抛错（fail loud，不静默归区）；
 *  - 分区顺序唯一真源 = `PLAN_SECTION_KEYS`（用户裁决的固定顺序）。
 */
import type { GraphRow } from '@shared/types/ipc'
import type { NodeStatus } from '@shared/types/graph'

export type PlanSectionKey = 'pending' | 'active' | 'done'

/** 分区顺序唯一真源：上（待执行）→ 中（正在执行）→ 下（已完成） */
export const PLAN_SECTION_KEYS: readonly PlanSectionKey[] = ['pending', 'active', 'done']

/** 待执行层：未上调度的工作 */
const PENDING_STATUSES: ReadonlySet<NodeStatus> = new Set<NodeStatus>([
  'draft',
  'proposed',
  'approved',
  'ready',
  'blocked',
])
/** 正在执行层：在途工作（needs_human = 等人的在途工作，并入本层，原置顶区退役） */
const ACTIVE_STATUSES: ReadonlySet<NodeStatus> = new Set<NodeStatus>([
  'in_progress',
  'verifying',
  'needs_human',
])
/** 已完成层：全部终态（failed 保留 danger 色，见 03-interaction.md §一） */
const DONE_STATUSES: ReadonlySet<NodeStatus> = new Set<NodeStatus>([
  'completed',
  'cancelled',
  'failed',
])

/** 状态 → 分区键（全枚举完备，未登记状态抛错） */
export function planSectionKeyOf(status: NodeStatus): PlanSectionKey {
  if (ACTIVE_STATUSES.has(status)) return 'active'
  if (DONE_STATUSES.has(status)) return 'done'
  if (PENDING_STATUSES.has(status)) return 'pending'
  throw new Error(`plan-sections: 未登记的状态 ${status}（NODE_STATUSES 完备性被破坏，禁止静默归区）`)
}

export interface PlanSection {
  key: PlanSectionKey
  rows: GraphRow[]
}

/**
 * 按固定顺序分区；空区不产出（03-interaction.md §一：区为空时整区隐藏）。
 * 各区行序 = 原 rows 顺序（保持树语序与既有序号稳定性）。
 */
export function buildPlanSections(rows: readonly GraphRow[]): PlanSection[] {
  const buckets = new Map<PlanSectionKey, GraphRow[]>()
  for (const key of PLAN_SECTION_KEYS) buckets.set(key, [])
  for (const r of rows) buckets.get(planSectionKeyOf(r.status))!.push(r)
  return PLAN_SECTION_KEYS.map((key) => ({ key, rows: buckets.get(key)! })).filter(
    (s) => s.rows.length > 0,
  )
}
