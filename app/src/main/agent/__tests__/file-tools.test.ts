/* ============================================================
 * ArkWork — 文件工具 Skill 单元测试（v0.16.0 / v0.51.0 恢复 + 增强）
 * 使用临时目录，不依赖 electron / db.js / @shared 别名
 *
 * v0.51.0（D255）：file-writer / file-editor 恢复（v0.50.0 退役时 FW/FE 段删除），
 * 段整体恢复并新增增强用例组 TC-FW2 / TC-FE2：
 *  - TC-FW2：append 分块写 / 内容上限 / 写后字节校验 / ensureParentDir（D249 回归）
 *  - TC-FE2：判码编辑（GBK）/ binary 拒编辑 / CRLF 容错 / 0 命中引导
 * ============================================================ */
import { fileWriter } from '../skills/file-writer.js'
import { fileEditor } from '../skills/file-editor.js'
import { globSearch } from '../skills/glob-search.js'
import { grepSearch } from '../skills/grep-search.js'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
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
async function writeFileTest(
  path: string,
  content: string,
  workspaceDir: string,
  overwrite?: boolean,
  append?: boolean,
) {
  return fileWriter(
    { path, content, overwrite, append } as { path: string; content: string; overwrite?: boolean; append?: boolean },
    makeCtx(workspaceDir) as unknown as Parameters<typeof fileWriter>[1],
  )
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

async function readRaw(path: string): Promise<Buffer> {
  const { readFile } = await import('node:fs/promises')
  return readFile(path)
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
  assert.match((res1 as { error: string }).error, /append=true|file-editor/, '拒绝文案给出 append / file-editor 出路')
  const res2 = await writeFileTest('a.txt', 'new', dir, true)
  assert.ok(!('status' in res2), 'overwrite=true 应成功')
})

test('file-writer: 禁止写入受保护路径 .env', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const res = await writeFileTest('.env', 'secret', dir)
  assert.equal((res as { status: string }).status, 'failed')
})

/* ---------- v0.51.0（TC-FW2）：append 分块写 / 上限 / 字节校验 / 父目录 ---------- */

test('TC-FW2-004 ★ append 分块写：首块新建、后续块追加、字节累加', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const first = await writeFileTest('manual.md', '# 标题\n\n第一章', dir)
  assert.ok(!('status' in first), '首块应成功（文件不存在，append 等效新建）')
  assert.equal((first as { created: boolean }).created, true)
  const second = await writeFileTest('manual.md', '\n\n第二章', dir, undefined, true)
  assert.ok(!('status' in second), '追加块应成功')
  assert.equal((second as { appended?: boolean }).appended, true, '追加块返回 appended 标记')
  const after = await readText(join(dir, 'manual.md'))
  assert.equal(after, '# 标题\n\n第一章\n\n第二章', '内容按块顺序拼接')
})

test('TC-FW2-004b append=true 时忽略 overwrite 语义（存在文件不拒绝）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('log.txt', 'L1', dir)
  const res = await writeFileTest('log.txt', '\nL2', dir, false, true)
  assert.ok(!('status' in res), 'append 不应因文件存在被拒')
  assert.equal(await readText(join(dir, 'log.txt')), 'L1\nL2')
})

test('TC-FW2-005 单次内容超 2MiB → 拒绝并给分块 append 指引', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const big = 'x'.repeat(2 * 1024 * 1024 + 1)
  const res = (await writeFileTest('big.txt', big, dir)) as { status: string; error: string }
  assert.equal(res.status, 'failed', '超限必须拒绝')
  assert.match(res.error, /2 MiB|2097152|分块|append/, '指引必须点明分块 append 出路')
})

test('TC-FW2-006 写后字节校验：内容按 utf-8 字节数回传（多字节中文）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  const text = '中文内容\n第二行'
  const res = (await writeFileTest('zh.txt', text, dir)) as { bytes: number }
  assert.equal(res.bytes, Buffer.byteLength(text, 'utf-8'), 'bytes 必须 = utf-8 编码字节数')
  const raw = await readRaw(join(dir, 'zh.txt'))
  assert.equal(raw.length, Buffer.byteLength(text, 'utf-8'), '磁盘字节数必须一致（截断防线）')
})

test('TC-FW2-007 ensureParentDir：深层新目录一次写入即创建（D249 回归）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  // win32 反斜杠形态的相对路径在 posix 上就是普通文件名 —— 用多层 / 路径验证
  const res = await writeFileTest('docs/v1/prototype/index.html', '<html></html>', dir)
  assert.ok(!('status' in res), '深层路径写入应成功')
  const after = await readText(join(dir, 'docs/v1/prototype/index.html'))
  assert.equal(after, '<html></html>')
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

/* ---------- v0.51.0（TC-FE2）：判码编辑 / binary 拒编辑 / CRLF 容错 ---------- */

test('TC-FE2-001 file-editor: 精确替换（基本路径回归）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('src.js', 'foo bar', dir)
  const res = await editFileTest('src.js', 'foo', 'qux', dir)
  assert.equal((res as { replacements: number }).replacements, 1)
  assert.equal(await readText(join(dir, 'src.js')), 'qux bar')
})

test('TC-FE2-004 ★ CRLF 容错：LF 形态 oldStr 命中 CRLF 文件，命中后归一 LF 写回', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  // Windows 实机痛点：file-reader 输出 LF 行尾，模型逐字复制的 oldStr 在 CRLF 盘上 0 命中
  await writeFile(join(dir, 'win.md'), '第一行\r\n第二行\r\n', 'utf-8')
  const res = (await editFileTest('win.md', '第一行\n第二行', '第一行\n第二行改', dir)) as {
    replacements: number
    crlfNormalized?: boolean
  }
  assert.equal(res.replacements, 1, 'CRLF 归一后应命中')
  assert.equal(res.crlfNormalized, true, '必须带 crlfNormalized 诊断标记（纪律⑨）')
  const after = await readText(join(dir, 'win.md'))
  assert.equal(after, '第一行\n第二行改\n', '命中后在归一文本上替换并统一 LF')
})

test('TC-FE2-005 CRLF 容错不做弯引号/Unicode 归一（0 命中仍报错引导）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  await writeFileTest('q.txt', '内容"引号"内容', dir)
  const res = (await editFileTest('q.txt', '内容“引号”内容', 'x', dir)) as { status: string; error: string }
  assert.equal(res.status, 'failed', '弯引号不得自动归一（会掩盖模型转义错误）')
  assert.match(res.error, /未找到 oldStr/, '0 命中引导文案保留')
  assert.match(res.error, /grep-search/, '引导先 grep 核对原文')
})

test('TC-FE2-002 GBK 文件判码编辑：按探测编码解码，写回恒 UTF-8', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  // GBK 字节：'中文标题' 的 GBK 编码（iconv 不可用则手填字节）
  const gbkBytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xb1, 0xea, 0xcc, 0xe2]) // 中文标题
  await writeFile(join(dir, 'gbk.txt'), gbkBytes)
  const res = (await editFileTest('gbk.txt', '中文标题', '中文改后', dir)) as {
    replacements: number
    encoding?: string
  }
  assert.equal(res.replacements, 1, 'GBK 文件按探测编码解码后应命中')
  const after = await readText(join(dir, 'gbk.txt'))
  assert.equal(after, '中文改后', '写回内容正确（readText 按 utf-8 解码成功即已转 UTF-8）')
})

test('TC-FE2-003 binary 文件拒绝编辑', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'arkwork-file-tools-'))
  // NUL 头 + 高字节 → detectEncoding 判 binary
  await writeFile(join(dir, 'bin.dat'), Buffer.from([0x00, 0x01, 0xff, 0xfe, 0xd0, 0xd0]))
  const res = (await editFileTest('bin.dat', 'x', 'y', dir)) as { status: string; error: string }
  assert.equal(res.status, 'failed', 'binary 必须拒绝')
  assert.match(res.error, /二进制/, '报错点明二进制')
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
