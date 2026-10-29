/* ============================================================
 * ArkWork — 阶段结论投递策略（v0.38.0 / D156）
 * 设计文档：docs/versions/v0.38.0/04-system-design.md §6.5 / §3-interaction §三
 *
 * 为什么要有这个文件：
 *   现场形态是"模型连续推理 8 轮无任何输出，然后一次性给最终结果"——用户无法区分
 *   "推进中"与"卡住"。实测原因是**缺少过程输出出口**：模型没有义务中途汇报，
 *   引擎也没有任何机制要求它。
 *
 *   本模块给两条互补的出口：
 *     ① 自动：计划提交里出现 done 转移 → 引擎直接生成一条结论（不依赖模型自觉）；
 *     ② 兜底：连续 N 轮既无计划提交也无结论 → 注入"请说明进展"指令。
 *
 * 硬规则：纯函数、叶子模块（只依赖 ledger/plan-diff 的类型）。
 * ============================================================ */
import type { PlanDiffResult } from '../ledger/plan-diff.js'

/**
 * 连续多少轮"既没提交计划、也没投递结论"时，强制要求模型产出阶段结论。
 * 取 4 的理由：现场"8 轮无输出"是可观测的坏体验；4 轮已能保证 10 轮以上任务
 * 至少出现 2 次结论，同时不至于让每个只读轮都被打扰。
 */
export const MAX_ROUNDS_WITHOUT_NOTE = 4

export interface NotePolicyState {
  /** 距上次"有输出"已过的轮数 */
  roundsSinceNote: number
}

/** 本轮发生的事情（由 loop 统计） */
export interface NotePolicyInput {
  /** 本轮是否提交过计划（task_plan） */
  plan: boolean
  /** 本轮是否投递过结论（turn_note） */
  note: boolean
}

export interface NotePolicyResult {
  /** true → 本轮应注入"请说明当前进展"指令 */
  inject: boolean
  /** 推进后的状态（调用方须回写） */
  state: NotePolicyState
}

export function createNotePolicyState(): NotePolicyState {
  return { roundsSinceNote: 0 }
}

/**
 * 推进节流计数器。
 * - 本轮有输出（plan 或 note）→ 归零，不注入；
 * - 否则计数 +1；达到上限 → 注入并要求调用方把计数归零（防刷屏）。
 */
export function advanceNotePolicy(state: NotePolicyState, calledThisRound: NotePolicyInput): NotePolicyResult {
  if (calledThisRound.plan || calledThisRound.note) {
    return { inject: false, state: { roundsSinceNote: 0 } }
  }
  const next = state.roundsSinceNote + 1
  if (next >= MAX_ROUNDS_WITHOUT_NOTE) {
    return { inject: true, state: { roundsSinceNote: 0 } }
  }
  return { inject: false, state: { roundsSinceNote: next } }
}

/**
 * 由计划提交的差异生成**自动**阶段结论。
 *
 * 只在"有项转为 done"时返回文案（其余变更不打扰用户 —— 新增/改状态属于过程细节，
 * 用户能在清单面板看到）。返回 null 表示本轮不投递。
 *
 * @param nextDoingText 下一个进行中项的文本（可选）；由调用方从账本读取后传入，
 *        使本函数保持纯函数（不需要 IO）。
 */
export function buildPlanCommitNote(diff: PlanDiffResult, nextDoingText?: string): string | null {
  if (diff.changed === 0) return null
  const done = diff.ops.filter((o) => o.kind === 'status' && o.to === 'done')
  if (done.length === 0) return null

  const names = done.map((o) => `「${o.text.slice(0, 30)}」`).join('、')
  return nextDoingText
    ? `已完成 ${names}，接下来 ${nextDoingText.slice(0, 40)}。`
    : `已完成 ${names}。`
}

/** replan 依据回执里依据文本的最大长度（超出截断，避免长粘贴淹没交互区）。 */
export const REPLAN_NOTE_REASON_MAX = 120

/**
 * v0.43.0（R5）：**replan 依据回执** —— 提交含新建项、且账本**提交前已有项**
 * （= 真 replan，而非首次建计划）时，把依据（reason）作为本轮目标简介展示在
 * 交互区（NoteBlock）。用户据此判断「凭什么改计划」，也对应面板标题的更新。
 *
 * 纯函数：`creates`/`hadItems`/`reason` 由调用方从 diff 与账本读取后传入。
 *
 * @param creates  本次提交新增项数（≤0 = 无 replan）
 * @param hadItems 提交前账本是否已有项（false = 首次建计划，不是 replan）
 * @param reason   replan 依据（plan-commit 门禁已保证非空，这里再做一次防御）
 */
export function buildReplanNote(creates: number, hadItems: boolean, reason: string): string | null {
  if (creates <= 0 || !hadItems) return null
  const head = reason.trim()
  if (head === '') return null
  const clipped = head.length > REPLAN_NOTE_REASON_MAX ? `${head.slice(0, REPLAN_NOTE_REASON_MAX)}…` : head
  return `本轮任务更新：${clipped}（新增 ${creates} 项）`
}

/* ============================================================
 * v0.48.4（D247）：turn_note 同内容去重
 *
 * 现场：结论不写 L1（刻意设计「输出不是输入」），模型不记得自己说过什么，
 * 每轮重新产出相同结论 → turn_note 反复投递同一句话刷屏（续聊后依然复现）。
 *
 * 修复面（run 作用域，不跨 run 持久化——续聊首轮允许重复一次，属可接受噪声）：
 *   - 保存最近 NOTE_DEDUP_WINDOW 条**规范化签名**，命中即视为重复；
 *   - 只记「成功投递」的结论（被拒重复不入窗，dupStreak 供观测）；
 *   - 归一化保守：trim + 连续空白折叠。不做大小写/标点折叠，防误伤不同结论。
 *
 * 硬规则不变：纯函数、叶子模块。
 * ============================================================ */

/** 同内容判定窗口：最近 N 条成功投递的签名（v0.48.4 唯一事实源） */
export const NOTE_DEDUP_WINDOW = 8

export interface NoteDedupState {
  /** 窗口内最近投递的规范化签名（sigs[0] 最旧） */
  sigs: string[]
  /** 连续被拒的重复投递次数（观测/日志用；成功投递时清零） */
  dupStreak: number
}

export function createNoteDedupState(): NoteDedupState {
  return { sigs: [], dupStreak: 0 }
}

/** 规范化签名：trim + 连续空白折叠（保守归一化，不做大小写/标点折叠防误伤） */
export function normalizeNoteSig(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

export interface NoteDedupCheckResult {
  dup: boolean
  /** 命中时：最近一条同内容投递的规范化文本（供回执摘要，调用方自行截断） */
  lastText?: string
}

/** 查重：命中窗口内任一签名即 dup（只读，不改状态） */
export function noteDedupCheck(state: NoteDedupState, text: string): NoteDedupCheckResult {
  const sig = normalizeNoteSig(text)
  if (!sig) return { dup: false }
  const idx = state.sigs.lastIndexOf(sig)
  return idx >= 0 ? { dup: true, lastText: state.sigs[idx] } : { dup: false }
}

/** 记录一次成功投递（窗口滚动；同时清零 dupStreak 由调用方负责或经此统一处理） */
export function noteDedupRecord(state: NoteDedupState, text: string): void {
  const sig = normalizeNoteSig(text)
  if (!sig) return
  state.sigs.push(sig)
  while (state.sigs.length > NOTE_DEDUP_WINDOW) state.sigs.shift()
  state.dupStreak = 0
}
