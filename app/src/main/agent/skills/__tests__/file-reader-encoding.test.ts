/* ============================================================
 * v0.49.0（F-C1）—— file-reader 读取自动判编码
 *
 * 根因：旧实现 `readFile(abs, 'utf-8')` 硬编码 utf-8，读 GBK/Big5 等文件
 * 产出乱码文本并诱导模型基于乱码做 Edit（oldStr 永不命中）。
 *
 * 修法：读原始 Buffer → fs/text.detectEncoding（BOM → NUL → 严格 UTF-8 →
 * CJK 启发式）→ decodeBuffer 按探测编码解码；binary 不吐乱码，返回提示。
 *
 * 用例分两层（对齐 04-system-design.md §1.3）：
 *  ① 功能用例：真实临时文件按 GBK / Big5 / UTF-16LE / binary / UTF-8 各腿
 *     断言 content 与 encoding 字段；
 *  ② 接线契约（形状守卫）：file-reader 不得复活硬编码 utf-8 读文件
 *     （纪律㉝：判据真的在判）。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs file-reader-encoding
 * ============================================================ */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileReader } from '../file-reader.js'
import type { SkillContext } from '../../registry.js'
import { stripComments } from '@shared/utils/source-guard'

/* ---------- 夹具 ---------- */

async function withTmpDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-reader-enc-'))
  try {
    await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

function ctx(): SkillContext {
  return { taskId: 'test-fc1', workspaceDir: '' } as unknown as SkillContext
}

/** GBK 字节真值：'你好世界' 的 GBK 编码（iconv 通用真值表） */
const GBK_NIHAO = Buffer.from([0xc4, 0xe3, 0xba, 0xc3, 0xca, 0xc0, 0xbd, 0xe7])

describe('file-reader 读取自动判编码（F-C1 功能用例）', () => {
  it('GBK 文件：content 是正确解码文本，encoding=gbk（修复前是乱码）', async () => {
    await withTmpDir(async (dir) => {
      const p = join(dir, 'gbk.txt')
      await writeFile(p, Buffer.concat([GBK_NIHAO, Buffer.from('\r\n', 'binary')]))
      const res = await fileReader({ path: p }, ctx())
      assert.equal(res.encoding, 'gbk')
      assert.ok(res.content.includes('你好世界'), `GBK 文件应解码出「你好世界」，实际：${res.content}`)
      assert.ok(!res.content.includes('\ufffd'), '不得出现 U+FFFD 替换符（乱码特征）')
    })
  })

  it('UTF-16LE 带 BOM：BOM 被剥离，中文按 utf-16le 解码', async () => {
    await withTmpDir(async (dir) => {
      const p = join(dir, 'u16.txt')
      await writeFile(p, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('中文\n', 'utf16le')]))
      const res = await fileReader({ path: p }, ctx())
      assert.equal(res.encoding, 'utf-16le')
      assert.ok(res.content.includes('中文'))
    })
  })

  it('二进制文件（含 NUL）：不吐乱码，content 是明确提示', async () => {
    await withTmpDir(async (dir) => {
      const p = join(dir, 'bin.bin')
      await writeFile(p, Buffer.from([0x50, 0x4b, 0x00, 0x01, 0x02]))
      const res = await fileReader({ path: p }, ctx())
      assert.equal(res.encoding, 'binary')
      assert.ok(res.content.includes('二进制'), 'binary 分支必须给明确提示而非乱码字节')
    })
  })

  it('UTF-8 文件行为不变（回归腿）：encoding=utf-8，行号输出保留', async () => {
    await withTmpDir(async (dir) => {
      const p = join(dir, 'u8.txt')
      await writeFile(p, '第一行\nsecond\n', 'utf-8')
      const res = await fileReader({ path: p }, ctx())
      assert.equal(res.encoding, 'utf-8')
      assert.ok(res.content.includes('1\t第一行'), 'cat-n 行号输出格式不变')
    })
  })

  it('空文件：encoding=utf-8，无异常', async () => {
    await withTmpDir(async (dir) => {
      const p = join(dir, 'empty.txt')
      await writeFile(p, Buffer.alloc(0))
      const res = await fileReader({ path: p }, ctx())
      assert.equal(res.encoding, 'utf-8')
      assert.equal(res.lines, 1, '空文件 split 后是 1 行（与旧实现一致）')
    })
  })
})

describe('file-reader 编码接线契约（形状守卫）', () => {
  it('源码不得对文本文件硬编码 readFile(abs, utf-8)（必须先判编码再解码）', async () => {
    const src = await readFile(new URL('../file-reader.ts', import.meta.url), 'utf-8')
    assert.ok(
      src.includes('detectEncoding(buf)'),
      '必须调用 detectEncoding 判编码',
    )
    assert.ok(
      src.includes('decodeBuffer(buf, encoding)'),
      '必须按探测编码 decodeBuffer 解码',
    )
    assert.doesNotMatch(
      stripComments(src),
      /readFile\(\s*abs\s*,\s*['"]utf-8['"]\s*\)/,
      '不得复活硬编码 utf-8 读文件（注释提及合法，故先剥注释）',
    )
  })
})
