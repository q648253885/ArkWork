/* ============================================================
 * v0.51.0 详测 — shell 签名预算 per-tool override（TC-SIG-001…004）
 *
 * 对应文档：docs/versions/v0.51.0/04-system-design.md §2.3
 *
 * 背景（A4）：写入回归内置通道后，shell 回归「构建/运行」职责；同签名
 * 合法重试（幂等安装、构建重跑）在长任务里会撞 5 次拦截 → shell 提到 20，
 * 其余工具维持 5（MAX_PER_SIGNATURE 语义不变）。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs signature-limit
 * ============================================================ */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const { stripComments } = await import('@shared/utils/source-guard.js')

const { SHELL_MAX_PER_SIGNATURE, effectiveSignatureLimitOf } = await import('../budget-limits.js')

const HERE = dirname(fileURLToPath(import.meta.url))
const LOOP_SRC = stripComments(
  readFileSync(resolve(HERE, '../loop.ts'), 'utf-8'),
)

describe('TC-SIG shell 签名预算 per-tool override（D255 / A4）', () => {
  test('TC-SIG-001 真值表：shell → 20（配置不参与），其余工具 → 配置 ?? 5', () => {
    assert.equal(SHELL_MAX_PER_SIGNATURE, 20, '常量唯一事实源钉死 20')
    // shell：项目配置即使更紧也不收紧（幂等重试余量是 shell 专属语义）
    assert.equal(effectiveSignatureLimitOf('shell', 3), 20)
    assert.equal(effectiveSignatureLimitOf('shell', undefined), 20)
    // 其余工具：显式配置优先，缺省 5（既有语义零变化）
    assert.equal(effectiveSignatureLimitOf('file-reader', 12), 12)
    assert.equal(effectiveSignatureLimitOf('file-reader', undefined), 5)
    assert.equal(effectiveSignatureLimitOf('task_plan', undefined), 5)
  })

  test('TC-SIG-002 接线契约：预算判定消费点走 effectiveSignatureLimitOf 唯一出口', () => {
    assert.match(
      LOOP_SRC,
      /effectiveSignatureLimitOf\(a\.tool, maxPerSignature\)/,
      '预算判定必须经纯函数唯一出口（防内联第二份判断，纪律⑦）',
    )
    // 反向核验：内联三目写法不得回流
    assert.doesNotMatch(
      LOOP_SRC,
      /a\.tool === 'shell' \? SHELL_MAX_PER_SIGNATURE : maxPerSignature/,
      '内联写法已由纯函数取代，回流即双事实源',
    )
  })

  test('TC-SIG-003 否定腿：其余工具常量未随 shell 提额（5 不变）', () => {
    assert.equal(effectiveSignatureLimitOf('grep-search', undefined), 5, '只读类维持 5')
    assert.equal(effectiveSignatureLimitOf('file-writer', undefined), 5, '写入类（同参写文件理应被拦）维持 5')
  })

  test('TC-SIG-004 SHELL_MAX_PER_SIGNATURE 从 loop.ts 导出（供用例与未来消费）', () => {
    assert.ok(SHELL_MAX_PER_SIGNATURE > 5, '提额方向正确')
  })
})
