/* ============================================================
 * ArkWork — 工具签名层预算常量与判定（v0.51.0 · D255 / A4）
 *
 * 为什么单独成文件：loop.ts 拉整张 electron 耦合模块图，测试无法直接
 * import；本文件是叶子模块（零 import），供 loop 消费、真值表用例直引。
 *
 * 背景（A4）：写入回归内置通道后，shell 回归「构建/运行」职责；同签名
 * 合法重试（幂等安装、构建重跑）在长任务里会撞 5 次拦截 → shell per-tool
 * override 提到 20，其余工具维持 5。不走 budgetCfg 扩展：TaskConfig 类型面
 * 不动；20 仍保留熔断语义（短窗重复确认归 RepeatTracker、D230 清单同参
 * 熔断不受影响）。
 * ============================================================ */

/** 其余工具的同签名上限（v0.28.0 定格 5，语义不变） */
export const MAX_PER_SIGNATURE = 5

/** shell 同签名上限（唯一事实源；幂等重试余量） */
export const SHELL_MAX_PER_SIGNATURE = 20

/**
 * 签名层预算的 per-tool 判定（纯函数，供真值表用例直接引用）。
 * shell → SHELL_MAX_PER_SIGNATURE（项目配置不收紧——幂等重试是 shell 专属语义）；
 * 其余工具 → 项目配置 ?? MAX_PER_SIGNATURE（既有语义零变化）。
 */
export function effectiveSignatureLimitOf(tool: string, configured?: number): number {
  return tool === 'shell' ? SHELL_MAX_PER_SIGNATURE : (configured ?? MAX_PER_SIGNATURE)
}
