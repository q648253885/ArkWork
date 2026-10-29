/* ============================================================
 * v0.48.3 详测 — Windows 命令宇宙：权限分级补齐（TC-WIN-012…023）
 *
 * 对应文档：docs/versions/v0.48.3/00-release-goal.md §三 F4（D237/D238/D239/D240）
 *          §三 F5（D241 normalizeForProtectedMatch）
 *
 * 覆盖：
 *  - baseCommand 剥 \ 路径前缀（D239）
 *  - 只读白名单：dir/type/findstr/fc/attrib/where + systeminfo/tasklist/ver（D237）
 *  - 高风险：del/erase/rd/reg 与 rm 同级；reject：format/diskpart（D238）
 *  - 轻写：copy/move/ren/md（D238）
 *  - 设备豁免：nul（D240）
 *  - PROTECTED_PATHS 归一化：win32 反斜杠匹配 + posix 不误报（D241/F5，A3 反向核验）
 *  - shell-risk 同步：del→medium、format→high、nul 豁免
 *
 * 运行（cwd=app）：
 *   node scripts/run-tests.mjs windows-commands
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  assessCommandRisk,
  baseCommand,
  evaluatePermission,
  normalizeForProtectedMatch,
  type PermissionContext,
} from '../permissions.js'
import { classifyShellRisk } from '../shell-risk.js'
import { isProtectedPath } from '../skills/file-tool-safety.js'

const WS = '/tmp/ws'

/** evaluatePermission 最小 ctx：default 模式（轻写放行 / 受保护路径 confirm）+ 零规则 */
const mkCtx = (command: string): PermissionContext => ({
  command,
  cwd: WS,
  workspaceDir: WS,
  mode: 'default',
  rules: { allow: [], ask: [], deny: [] },
})

/* ---------- TC-WIN-012 baseCommand 剥 \ 路径前缀（D239） ---------- */

test('TC-WIN-012 baseCommand：剥离 Windows 盘符/反斜杠路径前缀', () => {
  assert.equal(baseCommand('C:\\Windows\\System32\\del.exe foo'), 'del.exe')
  assert.equal(baseCommand('del foo.txt'), 'del')
  assert.equal(baseCommand('/usr/bin/cat x'), 'cat') // posix 路径前缀行为不变（A4）
  assert.equal(baseCommand('dir'), 'dir')
})

/* ---------- TC-WIN-013 工作区内只读白名单（D237） ---------- */

test('TC-WIN-013 dir/type/findstr/fc/attrib/where 工作区内 → allow（不再兜底 high-risk）', () => {
  for (const cmd of [
    'dir',
    'type src\\main\\x.ts',
    'findstr "TODO" src/x.ts',
    'fc a.txt b.txt',
    'attrib x.txt',
    'where node',
  ]) {
    const r = assessCommandRisk(cmd, WS)
    assert.equal(r.level, 'workspace-readonly', `「${cmd}」应为工作区内只读`)
    assert.equal(r.policy, 'allow')
  }
})

/* ---------- TC-WIN-014 工作区外只读查询（D237） ---------- */

test('TC-WIN-014 systeminfo/tasklist/ver → external-readonly（allow）', () => {
  for (const cmd of ['systeminfo', 'tasklist', 'ver']) {
    const r = assessCommandRisk(cmd, WS)
    assert.equal(r.level, 'external-readonly', `「${cmd}」应为系统信息只读查询`)
    assert.equal(r.policy, 'allow')
  }
})

/* ---------- TC-WIN-015 删除命令与 rm 同级（D238） ---------- */

test('TC-WIN-015 del/erase/rd/reg → high-risk（与 rm 同级同路径，不加码 reject）', () => {
  for (const cmd of ['del a.txt', 'erase a.txt', 'rd /s q', 'reg add HKCU\\X']) {
    const r = assessCommandRisk(cmd, WS)
    assert.equal(r.level, 'high-risk', `「${cmd}」应为高风险（确认后可执行）`)
    assert.equal(r.policy, 'confirm')
  }
})

/* ---------- TC-WIN-016 灾难命令 reject（D238） ---------- */

test('TC-WIN-016 format d: / diskpart → reject（黑名单）', () => {
  for (const cmd of ['format d:', 'FORMAT D:', 'diskpart']) {
    const r = assessCommandRisk(cmd, WS)
    assert.equal(r.level, 'reject', `「${cmd}」必须直接拒绝`)
  }
})

/* ---------- TC-WIN-017 轻写命令（D238） ---------- */

test('TC-WIN-017 copy/move/ren/md 工作区内 → light-write（首次确认后记住）', () => {
  for (const cmd of [
    'copy a.txt b.txt',
    'move a.txt sub/',
    'ren a.txt b.txt',
    'md newdir',
    'xcopy src dst /E',
    'robocopy src dst',
  ]) {
    const r = assessCommandRisk(cmd, WS)
    assert.equal(r.level, 'workspace-light-write', `「${cmd}」应为工作区内轻写`)
    assert.equal(r.policy, 'light-confirm')
  }
})

/* ---------- TC-WIN-018 设备豁免 nul（D240） ---------- */

test('TC-WIN-018 echo x > nul → 空设备豁免，不判「写工作区内文件」', () => {
  const r = assessCommandRisk('echo x > nul', WS)
  assert.equal(r.level, 'workspace-readonly', 'echo 只读主命令 + nul 空设备 → allow')
  assert.equal(r.policy, 'allow')
  // 对照组：真文件目标仍判轻写（豁免不得扩大化）
  const w = assessCommandRisk('echo x > out.log', WS)
  assert.equal(w.level, 'workspace-light-write')
})

/* ---------- TC-WIN-019 normalizeForProtectedMatch 平台归一化（F5 / D241） ---------- */

test('TC-WIN-019 normalizeForProtectedMatch：win32 折 \\ 为 /；posix 原样（A3 + A4 双腿）', () => {
  const orig = process.platform
  try {
    // 腿①：win32 —— 反斜杠绝对路径归一化后可命中
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    assert.equal(normalizeForProtectedMatch('C:\\ws\\.git\\config'), 'C:/ws/.git/config')
    assert.equal(isProtectedPath('C:\\ws\\.git\\config'), true, 'win32 下 .git 绝对路径必须命中（A3 反向核验）')
    assert.equal(isProtectedPath('C:\\ws\\src\\main.ts'), false, 'win32 下普通路径不得误报')
    // 腿②：posix —— 原样直通，反斜杠是合法文件名字符，不盲替换（A4）
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    assert.equal(normalizeForProtectedMatch('a\\.env'), 'a\\.env', 'posix 原样返回')
    assert.equal(isProtectedPath('a\\.env'), false, 'posix 下 a\\.env 是合法文件名，不得误报受保护')
    assert.equal(isProtectedPath('/ws/.env'), true, 'posix 正常 .env 命中不受影响')
  } finally {
    Object.defineProperty(process, 'platform', { value: orig, configurable: true })
  }
})

/* ---------- TC-WIN-020 touchesProtectedPath 集成（F5 消费点①） ---------- */

test('TC-WIN-020 win32 下 echo > C:\\ws\\.git\\config 命中受保护路径升级 ask；posix 同串不命中', () => {
  const orig = process.platform
  try {
    // 腿①：win32 —— evaluatePermission 全链（token 化 + resolve + normalizeForProtectedMatch）
    // 折叠后路径含 /.git/ → 命中受保护路径硬墙 → confirm 折叠为 ask，reason 指向受保护路径
    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true })
    const win = evaluatePermission(mkCtx('echo hi > C:\\ws\\.git\\config'))
    assert.equal(win.decision, 'ask', 'win32 下写 .git 路径必须升级为确认')
    assert.match(win.reason, /受保护路径/, '升级理由必须指向受保护路径')

    // 腿②：posix —— 反斜杠是字面文件名字符（不折叠），不匹配 .git/ 保护；
    // default 模式下工作区内轻写放行 → allow，且 reason 不得误报受保护路径
    Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true })
    const mac = evaluatePermission(mkCtx('echo hi > C:\\ws\\.git\\config'))
    assert.equal(mac.decision, 'allow', 'posix 下字面反斜杠文件名不得误触发受保护硬墙')
    assert.doesNotMatch(mac.reason, /受保护路径/, 'reason 不得出现受保护路径字样')
  } finally {
    Object.defineProperty(process, 'platform', { value: orig, configurable: true })
  }
})

/* ---------- TC-WIN-021 shell-risk 同步：del → medium（D238） ---------- */

test('TC-WIN-021 classifyShellRisk：del/erase/rd → medium（与 rm 同级）', () => {
  assert.equal(classifyShellRisk('del a.txt', WS, WS).level, 'medium')
  assert.equal(classifyShellRisk('erase a.txt', WS, WS).level, 'medium')
  assert.equal(classifyShellRisk('rd sub', WS, WS).level, 'medium')
  // rm 同级对照
  assert.equal(classifyShellRisk('rm a.txt', WS, WS).level, 'medium')
})

/* ---------- TC-WIN-022 shell-risk 同步：format/diskpart → high（D238） ---------- */

test('TC-WIN-022 classifyShellRisk：format d: / diskpart → high', () => {
  assert.equal(classifyShellRisk('format d:', WS, WS).level, 'high')
  assert.equal(classifyShellRisk('diskpart', WS, WS).level, 'high')
})

/* ---------- TC-WIN-023 shell-risk 设备豁免（D240） ---------- */

test('TC-WIN-023 classifyShellRisk：echo x > nul 不解析出写目标（low）', () => {
  const info = classifyShellRisk('echo x > nul', WS, WS)
  assert.equal(info.level, 'low')
  assert.equal(info.targetPath, undefined, 'nul 空设备不得被解析为写目标')
})
