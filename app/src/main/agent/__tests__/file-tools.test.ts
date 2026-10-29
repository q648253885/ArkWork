/* ============================================================
 * ArkWork — 文件工具 Skill 单元测试（v0.16.0）
 * 使用临时目录，不依赖 electron / db.js / @shared 别名
 * ============================================================ */
import { fileWriter } from '../skills/file-writer.js'
import { fileEditor } from '../skills/file-editor.js'
import { globSearch } from '../skills/glob-search.js'
import { grepSearch } from '../skills/grep-search.js'
import { mkdtemp, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert'

// 本地最小 SkillContext，避免加载 registry.ts 的完整模块图
interface TestCtx {
  taskId: string
  signal: AbortSignal
  workspaceDir: string
}

function makeCtx(workspaceDir: string): TestCtx {
  return {
    taskId: 'T-test',
    signal: new AbortController().signal,
    workspaceDir,
  }
}

// file-writer 的测试入口
async function writeFileTest(path: string, content: string, workspaceDir: string, overwrite?: boolean) {
  return fileWriter({ path, content, overwrite } as { path: string; content: string; overwrite?: boolean }, makeCtx(workspaceDir) as unknown as Parameters<typeof fileWriter>[1])
}

async function editFileTest(path: string, oldStr: string, newStr: string, workspaceDir: string, all?: boolean) {
  return fileEditor({ path, oldStr, newStr, all } as { path: string; oldStr: string; newStr: string; all?: boolean }, makeCtx(workspaceDir) as unknown as Parameters<typeof fileEditor>[1])
}

async function globTest(pattern: string, workspaceDir: string, path?: string) {
  return globSearch({ pattern, path } as { pattern: string; path?: string }, makeCtx(workspaceDir) as unknown as Parameters<typeof globSearch>[1])
}

async function grepTest(pattern: string, workspaceDir: string, glob?: string) {
  return grepSearch({ pattern, glob } as { pattern: string; glob?: string }, makeCtx(workspaceDir) as unknown as Parameters<typeof grepSearch>[1])
}

async function readText(path: string): Promise<string> {
  const { readFile } = await import('node:fs/promises')
  return readFile(path, 'utf-8')
}

test('file-writer: 新建文件并返回元信息', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const res = await writeFileTest('hello.txt', 'Hello\nWorld', dir)
  assert.ok(!('status' in res), '应成功而非失败')
  assert.equal((res as { bytes: number }).bytes, 11)
  assert.equal((res as { lines: number }).lines, 2)
  assert.equal((res as { created: boolean }).created, true)
})

test('file-writer: 覆盖已存在文件需 overwrite=true', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('a.txt', 'old', dir)
  const res1 = await writeFileTest('a.txt', 'new', dir)
  assert.equal((res1 as { status: string }).status, 'failed', '未设置 overwrite 应失败')
  const res2 = await writeFileTest('a.txt', 'new', dir, true)
  assert.ok(!('status' in res2), 'overwrite=true 应成功')
})

test('file-writer: 禁止写入受保护路径 .env', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const res = await writeFileTest('.env', 'secret', dir)
  assert.equal((res as { status: string }).status, 'failed')
})

/* ---------- v0.48.3（D246 / F8c）：path 控制字符守卫（JSON 转义歧义） ---------- */

test('v0.48.3 TC-FW-001: file-writer path 含控制字符（C:\\temp 的 \\t 已被解析为 TAB）→ 拒绝并给转义指引', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  // 真机静默变体：模型发 "C:\temp\out.txt" → JSON 解析成功但 \t 变 TAB、\o 已被
  // F8a 修复 → path = "C:<TAB>emp\out.txt"，写入落到诡异路径且无从自查。
  // F8a 对合法转义语义按设计不干预（见 TC-LN-044 腿③），此形态由终点守卫兜住。
  const poisoned = 'C:\temp\\out.txt' // JS 字面：\t = TAB（模拟解析后的损坏形态）
  const res = (await writeFileTest(poisoned, 'x', dir)) as { status: string; error: string }
  assert.equal(res.status, 'failed', '控制字符 path 必须拒绝，不得落盘')
  assert.match(res.error, /控制字符/, '错误必须点明控制字符')
  assert.match(res.error, /\\\\/, '指引必须给出 \\\\ 转义写法')
  assert.match(res.error, /C:\\temp/, '示例必须点名 C:\\temp 场景')
})

test('v0.48.3 TC-FW-002: file-editor path 含控制字符 → 同款拒绝（file 不读不写）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('src.js', 'foo', dir)
  // JS 字面 \t = TAB：模拟 "src\temp.js" 类路径解析后控制字符已进 path 的损坏形态
  const poisoned = 'src\temp.js'
  const res = (await editFileTest(poisoned, 'foo', 'bar', dir)) as { status: string; error: string }
  assert.equal(res.status, 'failed', '控制字符 path 必须拒绝')
  assert.match(res.error, /控制字符/)
  // 目标文件未被触碰（守卫先于读发生）
  const after = await readText(join(dir, 'src.js'))
  assert.equal(after, 'foo')
})

/* ---------- v0.17.5：content 非字符串友好错误 ---------- */

test('v0.17.5: file-writer content 传对象 → 明确字段名提示', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  // 模拟 LLM 误把多行代码塞进嵌套对象而非字符串
  const res = (await fileWriter(
    { path: 'bad.txt', content: { code: 'console.log("x")' } } as unknown as Parameters<typeof fileWriter>[0],
    makeCtx(dir) as unknown as Parameters<typeof fileWriter>[1],
  )) as { status: string; error: string }
  assert.equal(res.status, 'failed')
  assert.match(res.error, /content\s*必须是字符串/, '错误信息应明确提到 content 字段')
  assert.match(res.error, /当前类型=object/, '错误信息应说明当前类型')
})

test('v0.17.5: file-writer content 传数组 → 明确字段名提示', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const res = (await fileWriter(
    { path: 'bad2.txt', content: ['line1', 'line2'] as unknown as string } as unknown as Parameters<typeof fileWriter>[0],
    makeCtx(dir) as unknown as Parameters<typeof fileWriter>[1],
  )) as { status: string; error: string }
  assert.equal(res.status, 'failed')
  assert.match(res.error, /content\s*必须是字符串/, '错误信息应明确提到 content 字段')
})

test('v0.17.5: file-writer content 传字符串仍正常写入', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const text = '正常字符串'
  const res = (await writeFileTest('ok.txt', text, dir)) as { bytes: number; created: boolean }
  assert.ok(!('status' in res), '字符串 content 应成功')
  assert.equal(res.bytes, Buffer.byteLength(text, 'utf-8'), 'bytes 字段应为 utf-8 字节数')
})

test('v0.28.0 file-editor: 多命中且未传 all → 拒绝并引导唯一化', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('src.js', 'foo foo foo', dir)
  const res = (await editFileTest('src.js', 'foo', 'bar', dir)) as { status: string; error: string }
  assert.equal(res.status, 'failed')
  assert.match(res.error, /3 处/, '错误应说明命中数量')
  assert.match(res.error, /all=true/, '错误应给出 all=true 出口')
  // 拒绝时文件内容不得被修改
  const after = await readText(join(dir, 'src.js'))
  assert.equal(after, 'foo foo foo')
})

test('file-editor: 替换全部匹配', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('src.js', 'foo foo foo', dir)
  const res = await editFileTest('src.js', 'foo', 'bar', dir, true)
  assert.equal((res as { replacements: number }).replacements, 3)
  const after = await readText(join(dir, 'src.js'))
  assert.equal(after, 'bar bar bar')
})

test('file-editor: 未找到 oldStr 返回失败状态', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('src.js', 'foo', dir)
  const res = await editFileTest('src.js', 'baz', 'bar', dir)
  assert.equal((res as { status: string }).status, 'failed')
})

test('glob-search: 按扩展名查找文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await mkdir(join(dir, 'src'), { recursive: true })
  await writeFileTest('src/a.ts', '1', dir)
  await writeFileTest('src/b.ts', '2', dir)
  await writeFileTest('src/c.js', '3', dir)
  const res = await globTest('**/*.ts', dir)
  assert.ok(!('status' in res), 'glob-search 应成功')
  const matches = (res as { matches: string[] }).matches
  assert.equal(matches.length, 2)
  assert.ok(matches.includes('src/a.ts'))
  assert.ok(matches.includes('src/b.ts'))
})

test('grep-search: 在文件中搜索内容', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('a.ts', 'const x = 1\nconst y = 2', dir)
  await writeFileTest('b.ts', 'const z = 3', dir)
  const res = await grepTest('const', dir, '**/*.ts')
  assert.ok(!('status' in res), 'grep-search 应成功')
  const total = (res as { total: number }).total
  assert.equal(total, 3)
  assert.equal((res as { scannedFiles: number }).scannedFiles, 2)
})
