/* ============================================================
 * ArkWork — 原子写锁重试共享助手（v0.48.3 · D242/D243 · F6）
 * 设计文档 docs/versions/v0.48.3/00-release-goal.md §三 F6 / W5-W7
 *
 * 背景（v0.36.4 D119 已在 store/db.ts 验证过同款参数）：Windows 上 rename /
 * writeFile 的目标被杀毒软件 / Windows 索引器 / 同步盘（OneDrive 等）短暂
 * 持有时抛 EPERM / EACCES / EBUSY；Node 不自动重试。v0.48.3 之前该防御只
 * 覆盖 store/db.ts（任务图/DB 落盘），工作区写入主路径（fs/write.ts 编辑器
 * 保存、skills/file-writer.ts agent 写文件）撞锁即直接失败 —— 这是
 * 「Windows 文件写入能力弱」的主根因之一（D242/D243）。
 *
 * 本模块是锁判定与退避重试的【单一事实源】：
 *  - isRenameLockError：锁类错误判定（EPERM/EACCES/EBUSY），从 db.ts 迁出；
 *  - withLockRetry：退避重试外壳（默认 25/50/100/200ms + 抖动，与 D119 同参）。
 *
 * 语义取舍（设计文档 F6 明确）：本助手**只做重试，不做直写兜底**——调用方
 * 各自决定失败语义（db.ts 有自己的直写兜底不搬来；write.ts 重试耗尽按现状
 * 抛 E_WRITE_FAILED——编辑器保存语义下撕裂文件比保存失败更糟）。
 * ============================================================ */

/** rename / writeFile 撞锁类错误（Windows EPERM/EACCES/EBUSY；POSIX 上一般不出现） */
export function isRenameLockError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException)?.code
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY'
}

/** 退避用 sleep（避免引入 timers/promises 的顶层依赖差异；与 db.ts D119 同款） */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 与 D119（v0.36.4）同参的默认退避序列 */
export const DEFAULT_LOCK_BACKOFF_MS = [25, 50, 100, 200] as const

export interface LockRetryOptions {
  /** 最大重试次数（不含首发；默认取退避序列长度 = 4） */
  retries?: number
  /** 退避序列（默认 25/50/100/200ms，超长部分重复末档） */
  backoffMs?: number[]
}

/**
 * 撞锁退避重试外壳：fn 首发失败且为锁类错误 → 按退避序列重试；
 * 非锁类错误（如 ENOSPC / ENOENT）不做重试表演，立即抛出。
 * 重试耗尽仍失败 → 抛最后一次的锁类错误（调用方决定后续语义）。
 *
 * 与 db.ts::atomicWriteFile 的内部重试语义一致（同参数同判定），
 * 区别仅在于耗尽后的处置：db 层有直写兜底，本助手不越俎代庖。
 */
export async function withLockRetry<T>(
  fn: () => Promise<T>,
  opts: LockRetryOptions = {},
): Promise<T> {
  const backoffs = opts.backoffMs && opts.backoffMs.length > 0 ? opts.backoffMs : [...DEFAULT_LOCK_BACKOFF_MS]
  const maxRetries = opts.retries ?? backoffs.length
  try {
    return await fn()
  } catch (err) {
    if (!isRenameLockError(err)) throw err
    let lastErr = err
    for (let i = 0; i < maxRetries; i++) {
      const ms = backoffs[Math.min(i, backoffs.length - 1)] ?? 200
      await sleep(ms + Math.floor(Math.random() * 15))
      try {
        return await fn()
      } catch (retryErr) {
        if (!isRenameLockError(retryErr)) throw retryErr
        lastErr = retryErr
      }
    }
    throw lastErr
  }
}
