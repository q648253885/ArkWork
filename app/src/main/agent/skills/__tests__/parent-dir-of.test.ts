/**
 * v0.49.0（D249）—— ensureParentDir / parentDirOf win32 分隔符兼容
 *
 * 根因：旧实现 `abs.includes('/') ? abs.slice(0, abs.lastIndexOf('/')) : ''`
 * 只识别 `/`；win32 `resolve()` 产出反斜杠绝对路径 → parent 恒空 → mkdir 恒跳过
 * → file-writer 写入新子目录必报 ENOENT（v0.48.3 G3 写入链漏网）。
 *
 * 用例分三层（对齐 04-system-design.md §1.3）：
 *  ① parentDirOf 纯函数真值表（宿主平台形态 + win32 形态字符串经平台 dirname 可证）；
 *  ② 功能用例：tmp 目录三层数写入，父目录真实创建；
 *  ③ 接线契约（形状守卫）：手工切片不得复活、dirname 必须在场（纪律㉝：判据真的在判）。
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parentDirOf, ensureParentDir } from '../file-tool-safety.js'

describe('parentDirOf（D249 纯函数真值表）', () => {
  it('posix 形态：带 / 分隔的绝对路径取父目录', () => {
    assert.equal(parentDirOf('/a/b/c.txt'), '/a/b')
  })

  it('posix 形态：根路径 parent === abs → 空串守卫', () => {
    assert.equal(parentDirOf('/'), '')
  })

  it('posix 形态：裸文件名（无分隔符）不产父目录（与旧逻辑一致）', () => {
    assert.equal(parentDirOf('f.txt'), '')
  })

  it('posix 形态：相对多级路径取父目录', () => {
    assert.equal(parentDirOf('src/out/x.ts'), 'src/out')
  })

  it('win32 形态路径：win32 宿主实测取父目录；posix 宿主等价裸文件名（零变化）', () => {
    const winShape = 'C:\\ws\\src\\out.txt'
    if (process.platform === 'win32') {
      // win32 上 dirname 切 `\`：修复前旧实现返回 ''（mkdir 恒跳过 → ENOENT），修复后正确取父
      assert.equal(parentDirOf(winShape), 'C:\\ws\\src')
    } else {
      // posix 宿主上该串无 `/`，等价裸文件名 → 不产父目录（旧实现同值，posix 行为逐字节不变）
      assert.equal(parentDirOf(winShape), '')
    }
  })

  it('反斜杠在 posix 上是合法文件名字符：dirname 不切（posix 行为逐字节不变）', () => {
    const p = '/a/b\\c/d.txt'
    assert.equal(parentDirOf(p), '/a/b\\c')
  })
})

describe('ensureParentDir（D249 功能用例）', () => {
  it('三层数不存在时创建全部父目录', async () => {
    const root = await mkdtemp(join(tmpdir(), 'arkwork-parent-dir-'))
    try {
      const target = join(root, 'a', 'b', 'c', 'out.txt')
      await ensureParentDir(target)
      const s = await stat(join(root, 'a', 'b', 'c'))
      assert.equal(s.isDirectory(), true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('已存在的父目录幂等（recursive mkdir 不抛）', async () => {
    const root = await mkdtemp(join(tmpdir(), 'arkwork-parent-dir-'))
    try {
      await mkdir(join(root, 'x'), { recursive: true })
      await ensureParentDir(join(root, 'x', 'y.txt'))
      assert.equal((await stat(join(root, 'x'))).isDirectory(), true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe('D249 接线契约（形状守卫，纪律㉝；剥注释唯一真源，纪律㉒）', () => {
  it('file-tool-safety.ts 不得复活手工切片判据', async () => {
    const { readFileSync } = await import('node:fs')
    const { stripComments } = await import('@shared/utils/source-guard.js')
    const src = stripComments(
      readFileSync(new URL('../file-tool-safety.ts', import.meta.url), 'utf-8'),
    )
    assert.ok(
      !src.includes("abs.includes('/')"),
      '禁止复活 abs.includes(\'/\') 手工切片（D249 根因判据）',
    )
    assert.ok(src.includes('dirname(abs)'), 'parentDirOf 必须使用 path.dirname')
    assert.ok(src.includes('export function parentDirOf'), 'parentDirOf 必须导出（真值表载体）')
  })

  it('file-writer 仍经 ensureParentDir 创建父目录（消费方零改签名）', async () => {
    const { readFileSync } = await import('node:fs')
    const { stripComments } = await import('@shared/utils/source-guard.js')
    const src = stripComments(
      readFileSync(new URL('../file-writer.ts', import.meta.url), 'utf-8'),
    )
    assert.ok(src.includes('await ensureParentDir(abs)'), 'file-writer 必须调用 ensureParentDir')
  })
})
