/**
 * v0.49.0（F-B2/F-B3）—— plan-sections 纯函数组
 *
 * 纪律⑦：表驱动穷尽用例必须遍历枚举全体（NODE_STATUSES 11 态逐个断言归属）；
 * 纪律㉖：分区顺序唯一真源 = PLAN_SECTION_KEYS，禁止在用例外再写字面量数组。
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { NODE_STATUSES, type NodeStatus } from '@shared/types/graph'
import type { GraphRow } from '@shared/types/ipc'
import {
  PLAN_SECTION_KEYS,
  buildPlanSections,
  planSectionKeyOf,
} from '../plan-sections.js'

function rowOf(id: string, status: NodeStatus): GraphRow {
  return {
    id,
    layer: 'task',
    depth: 0,
    title: `t-${id}`,
    status,
    hasChildren: false,
  } as GraphRow
}

describe('planSectionKeyOf（纪律⑦：NODE_STATUSES 全枚举遍历）', () => {
  // 11 态 × 期望分区 —— 与 NODE_STATUSES 全集互证：断言行数 = 枚举长度
  const EXPECTED: Record<NodeStatus, 'pending' | 'active' | 'done'> = {
    draft: 'pending',
    proposed: 'pending',
    approved: 'pending',
    ready: 'pending',
    blocked: 'pending',
    in_progress: 'active',
    verifying: 'active',
    needs_human: 'active',
    completed: 'done',
    cancelled: 'done',
    failed: 'done',
  }

  it('表驱动：11 态全体逐一归属，无遗漏无多余', () => {
    // 前提断言（纪律⑧：先断言前提，前提变了要响亮失败）
    assert.equal(NODE_STATUSES.length, Object.keys(EXPECTED).length)
    for (const status of NODE_STATUSES) {
      assert.equal(planSectionKeyOf(status), EXPECTED[status], `状态 ${status} 归属`)
    }
  })

  it('未知状态抛错（fail loud，禁止静默归区）', () => {
    assert.throws(() => planSectionKeyOf('nope' as NodeStatus), /未登记的状态/)
  })
})

describe('buildPlanSections', () => {
  it('固定顺序 pending → active → done（顺序唯一真源）', () => {
    const sections = buildPlanSections([
      rowOf('a', 'completed'),
      rowOf('b', 'in_progress'),
      rowOf('c', 'ready'),
    ])
    assert.deepEqual(sections.map((s) => s.key), PLAN_SECTION_KEYS)
    assert.deepEqual(sections.map((s) => s.key), ['pending', 'active', 'done'])
  })

  it('空区不产出（区为空时整区隐藏）', () => {
    const sections = buildPlanSections([rowOf('a', 'in_progress')])
    assert.equal(sections.length, 1)
    assert.equal(sections[0].key, 'active')
  })

  it('各区行序 = 原 rows 顺序（树语序保持）', () => {
    const sections = buildPlanSections([
      rowOf('p1', 'ready'),
      rowOf('p2', 'blocked'),
      rowOf('a1', 'in_progress'),
      rowOf('a2', 'needs_human'),
      rowOf('d1', 'failed'),
    ])
    const pending = sections.find((s) => s.key === 'pending')!
    const active = sections.find((s) => s.key === 'active')!
    const done = sections.find((s) => s.key === 'done')!
    assert.deepEqual(pending.rows.map((r) => r.id), ['p1', 'p2'])
    assert.deepEqual(active.rows.map((r) => r.id), ['a1', 'a2'])
    assert.deepEqual(done.rows.map((r) => r.id), ['d1'])
  })

  it('空输入产出空数组（不是三个空区）', () => {
    assert.deepEqual(buildPlanSections([]), [])
  })

  it('needs_human 并入 active 层（原置顶区退役的判据前提）', () => {
    const sections = buildPlanSections([rowOf('h', 'needs_human')])
    assert.equal(sections[0].key, 'active')
  })
})
