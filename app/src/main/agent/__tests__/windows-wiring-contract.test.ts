/* ============================================================
 * v0.48.3 详测 — Windows 接线契约（TC-WIN-024…027）
 *
 * 对应文档：docs/versions/v0.48.3/00-release-goal.md §三 F1/F2/F8b + §四 W2/W9
 *
 * ★ 为什么用源码契约而不是行为测试（纪律③/⑭）
 *   spawn / taskkill 的真实行为只能在 Windows 实机验证（A6 待用户实机确认）；
 *   mac 上能钉死的是「接线存在 + 收敛完整 + posix 分支逐字节不变」：
 *     · WIRE-024 chcp 65001 前缀 + windowsHide（A4：posix 半支逐字节）
 *     · WIRE-025 killTree 三调用点收敛 + taskkill /T /F + 全文件无裸 .kill(
 *     · WIRE-026 act.ts 普通 skill 分支的 _raw-only 通用诊断（D225 模式推广）
 *     · WIRE-027 clipRawArgs 函数级（诊断回显口径：转义 + 截断）
 *
 * 运行（cwd=app）：
 *   node scripts/run-tests.mjs windows-wiring-contract
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 纪律⑲：注释剥离只用唯一真源（自写正则会把字符串里的 `/*` 之后整段吞掉）
const { stripComments } = await import('@shared/utils/source-guard.js')

const HERE = dirname(fileURLToPath(import.meta.url))
const MAIN_ROOT = resolve(HERE, '../..') // → src/main/
const SHELL_SRC = join(MAIN_ROOT, 'agent/skills/shell.ts')
const ACT_SRC = join(MAIN_ROOT, 'agent/engine/act.ts')

function readSrc(absPath: string): string {
  return stripComments(readFileSync(absPath, 'utf-8'))
}

/**
 * 截取源码区间（含起点，不含终点）。锚点定位用**原文**、断言用**剥注释后**文本
 * （与 ledger-wiring-contract 同款 —— 否则「断言没命中」会退化成「锚点没命中」）。
 */
function sliceRaw(absPath: string, from: string, to: string, label: string): string {
  const raw = readFileSync(absPath, 'utf-8')
  const i = raw.indexOf(from)
  assert.notEqual(i, -1, `未找到区间起点：${label} → ${from}`)
  const j = raw.indexOf(to, i)
  assert.notEqual(j, -1, `未找到区间终点：${label} → ${to}`)
  return stripComments(raw.slice(i, j))
}

/* ============================================================
 * TC-WIN-024：F1 / W2 —— shell spawn 的 win32 分支 chcp 65001 前缀
 * ============================================================ */

test('TC-WIN-024 shell spawn：win32 半支 cmd /c + chcp 65001 + windowsHide；posix 半支逐字节不变（A4）', () => {
  const region = sliceRaw(
    SHELL_SRC,
    'const isWin = process.platform',
    'child.stdout',
    'spawn 三元分支',
  )
  // win32 半支：cmd /c + chcp 65001 前缀 + 窗口隐藏（D234 编码 / 后台静默）
  assert.match(region, /spawn\('cmd', \['\/c', `chcp 65001 >nul & \$\{command\}`\]/, 'win32 半支必须是 cmd /c + chcp 65001 前缀')
  assert.match(region, /windowsHide: true/, 'win32 spawn 必须隐藏控制台窗口')
  // A4：posix 半支逐字节钉死 —— 不得因 win32 分支的引入而变化
  assert.match(region, /: spawn\('sh', \['-c', command\], \{ cwd \}\)/, 'posix 半支保持 sh -c 原样')
  // chcp 只允许出现在 win32 半支（全文恰一处，不污染 posix）
  const full = readSrc(SHELL_SRC)
  assert.equal((full.match(/chcp 65001/g) ?? []).length, 1, 'chcp 65001 全文件恰一处（posix 侧零污染）')
})

/* ============================================================
 * TC-WIN-025：F2 / W2 —— killTree 收敛三调用点 + taskkill 树杀
 * ============================================================ */

test('TC-WIN-025 killTree：三调用点收敛、taskkill /T /F、全文件无裸 .kill( 旁路', () => {
  const full = readSrc(SHELL_SRC)
  // 定义 1 处 + 调用 3 处（stdout 截断 / 超时 / abort）—— 多一处少一处都说明收敛破了
  assert.equal(
    (full.match(/\bkillTree\(/g) ?? []).length,
    4,
    'killTree 必须恰 4 处（1 定义 + 3 调用：stdout 截断 / 超时 / abort）',
  )
  // win32 树杀：taskkill /pid <pid> /T /F（/T 连带孙进程 / /F 强制）
  assert.match(full, /spawn\('taskkill', \['\/pid', String\(child\.pid\), '\/T', '\/F'\]/, 'win32 必须走 taskkill /T /F 树杀')
  // 裸 .kill( 只允许存在于 killTree 函数体内（posix SIGTERM→SIGKILL），
  // 区间外出现 = 收敛旁路（cmd 被杀而孙进程残留的旧缺陷回归）
  const fnRegion = sliceRaw(SHELL_SRC, 'function killTree(', '/** 解析 cwd', 'killTree 函数体')
  assert.match(fnRegion, /child\.kill\('SIGTERM'\)/, 'posix 半支保留 SIGTERM → SIGKILL 语义')
  const raw = readFileSync(SHELL_SRC, 'utf-8')
  const iFn = raw.indexOf('function killTree(')
  const before = stripComments(raw.slice(0, iFn))
  const after = stripComments(raw.slice(iFn))
  const fnEnd = after.indexOf('function resolveCwd')
  const outside = before + (fnEnd >= 0 ? after.slice(fnEnd) : '')
  assert.doesNotMatch(outside, /\.kill\(/, 'killTree 之外不得残留任何 .kill( 直调（收敛旁路）')
})

/* ============================================================
 * TC-WIN-026：F8b / W9 —— act.ts 普通 skill 分支的 _raw-only 通用诊断
 * ============================================================ */

test('TC-WIN-026 act.ts 普通 skill 分支：_raw-only args 先于 invokeSkill 抛诊断（D225 推广）', () => {
  const region = sliceRaw(
    ACT_SRC,
    'if (!skill) throw new Error(unknownToolError',
    'invokeSkill(skill.id',
    '普通 skill 分支 _raw 诊断段',
  )
  // 诊断三要素：定罪（arguments 非法 JSON）+ 回显（clipRawArgs 原文）+ 指引（Windows 转义写法）
  assert.match(region, /_raw/, '必须检查 args._raw（适配器降级形态）')
  assert.match(region, /不是合法 JSON/, '必须点明 arguments 不是合法 JSON')
  assert.match(region, /clipRawArgs\(/, '必须经 clipRawArgs 回显原文（单一事实源）')
  assert.match(region, /Windows 反斜杠路径未转义/, '必须给出 Windows 路径的定罪指引')
  assert.match(region, /src\\\\main\\\\x\.ts/, '指引必须给出具体示例（src\\main\\x.ts 的 \\m 非法转义）')
})

/* ============================================================
 * TC-WIN-027：clipRawArgs 函数级（F8b 诊断回显口径）
 * ============================================================ */

test('TC-WIN-027 clipRawArgs：不可见字符转义 \\uXXXX 字面 + 折叠空白 + 截断 200 带 …', async () => {
  const { clipRawArgs } = await import('../engine/act.js')
  // 不可见格式字符（BOM/零宽）转成 \uXXXX 字面再回显 —— 否则被终端渲染吞掉无法定罪
  // （hex 为小写：Number.toString(16) 标准输出）
  assert.equal(clipRawArgs('\uFEFF{"a":1}'), '\\ufeff{"a":1}')
  assert.equal(clipRawArgs('{\u200b"a"\u200d}'), '{\\u200b"a"\\u200d}')
  // 空白折叠：换行/多空格 → 单空格（原文回显不被行结构撕裂）
  assert.equal(clipRawArgs('{"a":\n   1}'), '{"a": 1}')
  // 截断 200 字符 + 尾标 …（长原文不撑爆 observation）
  const long = 'x'.repeat(300)
  const clipped = clipRawArgs(long)
  assert.equal(clipped.length, 201, '200 字符 + … 尾标')
  assert.ok(clipped.endsWith('…'))
  // 正常 ASCII 不画蛇添足（不转义、不折叠单空格）
  assert.equal(clipRawArgs('{"path":"a.txt"}'), '{"path":"a.txt"}')
})
