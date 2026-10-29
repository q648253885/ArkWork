/* ============================================================
 * v0.48.3 详测 — 原子写锁重试共享助手（TC-WIN-001…006）
 *
 * 对应文档：docs/versions/v0.48.3/00-release-goal.md §三 F6 / W5–W7
 *          docs/versions/v0.48.3/testcases/tc-windows-tools.md
 *
 * 覆盖：
 *  - isRenameLockError 判定（EPERM/EACCES/EBUSY；非锁类立即抛）
 *  - withLockRetry 首发成功 / 重试成功 / 非锁错误不重试 / 耗尽抛最后锁错误
 *
 * 运行（cwd=app）：
 *   node scripts/run-tests.mjs atomic-rename
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isRenameLockError,
  withLockRetry,
  DEFAULT_LOCK_BACKOFF_MS,
} from '../atomic-rename.js'

const lockErr = (code: string) => {
  // message 必须随 code 生成（assert.rejects 的正则匹配的是 message，不是 code）
  const e = new Error(`${code}: operation not permitted, rename`) as NodeJS.ErrnoException
  e.code = code as NodeJS.ErrnoException['code']
  return e
}

/* ---------- TC-WIN-001 isRenameLockError ---------- */

test('TC-WIN-001 isRenameLockError：EPERM/EACCES/EBUSY 判锁；非锁类错误不判', () => {
  assert.equal(isRenameLockError(lockErr('EPERM')), true)
  assert.equal(isRenameLockError(lockErr('EACCES')), true)
  assert.equal(isRenameLockError(lockErr('EBUSY')), true)
  assert.equal(isRenameLockError(lockErr('ENOENT')), false)
  assert.equal(isRenameLockError(lockErr('ENOSPC')), false)
  assert.equal(isRenameLockError(new Error('plain error')), false)
  assert.equal(isRenameLockError(undefined), false)
  assert.equal(isRenameLockError('str'), false)
})

/* ---------- TC-WIN-002 withLockRetry 首发成功 ---------- */

test('TC-WIN-002 withLockRetry：首发成功零重试（fn 恰调用 1 次）', async () => {
  let calls = 0
  const out = await withLockRetry(async () => {
    calls++
    return 'ok'
  })
  assert.equal(out, 'ok')
  assert.equal(calls, 1)
})

/* ---------- TC-WIN-003 重试后成功 ---------- */

test('TC-WIN-003 withLockRetry：锁错误退避重试后成功（EPERM×2 → 第 3 次成功）', async () => {
  let calls = 0
  const out = await withLockRetry(
    async () => {
      calls++
      if (calls < 3) throw lockErr('EPERM')
      return 'recovered'
    },
    { backoffMs: [1, 1, 1, 1] }, // 测试环境不真等 25/50/100ms
  )
  assert.equal(out, 'recovered')
  assert.equal(calls, 3)
})

/* ---------- TC-WIN-004 非锁错误立即抛 ---------- */

test('TC-WIN-004 withLockRetry：非锁错误（ENOENT）不做重试表演，立即抛（fn 恰调用 1 次）', async () => {
  let calls = 0
  await assert.rejects(
    withLockRetry(
      async () => {
        calls++
        throw lockErr('ENOENT')
      },
      { backoffMs: [1] },
    ),
    /ENOENT/,
  )
  assert.equal(calls, 1)
})

/* ---------- TC-WIN-005 耗尽抛最后锁错误 ---------- */

test('TC-WIN-005 withLockRetry：重试耗尽抛最后一次锁类错误（retries=1 → 共 2 次调用）', async () => {
  let calls = 0
  await assert.rejects(
    withLockRetry(
      async () => {
        calls++
        throw lockErr(calls === 1 ? 'EPERM' : 'EBUSY')
      },
      { retries: 1, backoffMs: [1] },
    ),
    /EBUSY/,
  )
  assert.equal(calls, 2)
})

/* ---------- TC-WIN-006 默认退避序列 ---------- */

test('TC-WIN-006 withLockRetry：默认退避序列与 D119 同参（25/50/100/200）', async () => {
  assert.deepEqual([...DEFAULT_LOCK_BACKOFF_MS], [25, 50, 100, 200])
  // 默认 retries = 序列长度 = 4 → 耗尽时 fn 共调用 5 次
  let calls = 0
  await assert.rejects(
    withLockRetry(async () => {
      calls++
      throw lockErr('EPERM')
    }, { backoffMs: [1, 1, 1, 1] }),
    /EPERM/,
  )
  assert.equal(calls, 5)
})
