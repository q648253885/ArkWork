/* ============================================================
 * v0.51.0 详测 — 写入类技能恢复接线契约（TC-RESTORE-001…006）
 *
 * 对应文档：docs/versions/v0.51.0/04-system-design.md §三 W4–W6
 *
 * 全部为源码契约（纪律③/⑭/㉔）：v0.51.0 反转 v0.50.0 退役决策（D255）——
 * 写入职责从 shell 收回内置通道。本文件把 v0.50.0 的 TC-RETIRE-* 断言
 * **整体改写为恢复契约**（旧断言会反向护住已消除的退役态），肯定腿
 * （接线存在）+ 否定腿（shell 引导不得再推荐写文件）双向钉死。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs v051-restore
 * ============================================================ */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const { stripComments } = await import('@shared/utils/source-guard.js')

const HERE = dirname(fileURLToPath(import.meta.url))
// MAIN_ROOT = app/src/main/；SRC_ROOT = app/src/
const MAIN_ROOT = resolve(HERE, '../..')
const SRC_ROOT = resolve(MAIN_ROOT, '..')
function src(rel: string): string {
  return readFileSync(join(SRC_ROOT, rel), 'utf-8')
}
function srcStripped(rel: string): string {
  return stripComments(src(rel))
}

const SEED_SRC = src('main/store/seed.ts')
const REGISTRY_SRC = srcStripped('main/agent/registry.ts')
const ACT_SRC = srcStripped('main/agent/engine/act.ts')
const LOOP_SRC = srcStripped('main/agent/engine/loop.ts')
const PSEUDO_SRC = srcStripped('main/agent/engine/pseudo-call.ts')
const STAGE_GATES_SRC = srcStripped('main/skills/builtin/react-core-skills/stage-gates.ts')
const RENDERER_CONST_SRC = src('renderer/constants.ts')
const PERMISSIONS_SRC = srcStripped('main/agent/permissions.ts')
const SHELL_SRC = srcStripped('main/agent/skills/shell.ts')
const PLATFORM_BRIEF_SRC = srcStripped('main/system/platform-brief.ts')

describe('TC-RESTORE-001/002 seed 恢复（W5）', () => {
  test('TC-RESTORE-001 skill 种子与 defaultSkillIds 含 file-writer / file-editor', () => {
    assert.match(SEED_SRC, /id: 'S-core\.file-writer'/, 'file-writer 种子必须恢复')
    assert.match(SEED_SRC, /id: 'S-core\.file-editor'/, 'file-editor 种子必须恢复')
    assert.match(SEED_SRC, /'S-core\.file-writer'/, 'defaultSkillIds 必须含 file-writer')
    assert.match(SEED_SRC, /'S-core\.file-editor'/, 'defaultSkillIds 必须含 file-editor')
    // 三个内置 agent version 全部 bump 到 0.51.0（触发存量同步）
    assert.equal((SEED_SRC.match(/version: '0\.51\.0'/g) ?? []).length, 3, '三份内置 agent 全部同步 0.51.0')
    // append 分块写教学进种子描述
    assert.match(SEED_SRC, /append/, 'file-writer 种子描述须教 append 分块写')
  })

  test('TC-RESTORE-002 systemPrompt 写入引导回归内置工具（shell 不再写文件）', () => {
    assert.match(SEED_SRC, /写文件 → file-writer/, '写入引导恢复')
    assert.match(SEED_SRC, /file-editor/, '编辑引导恢复')
    assert.match(SEED_SRC, /禁止用 shell 写\/编辑文件/, 'shell 写文件禁令进 prompt')
    assert.doesNotMatch(SEED_SRC, /写入统一走 shell/, 'v0.50.0 旧引导必须移除')
    // 读类禁令保留
    assert.match(SEED_SRC, /禁止用 shell 做 cat \/ grep \/ find \/ head \/ tail \/ wc/, '读类禁令保留')
    // file-reader 描述恢复 file-editor 引用
    assert.match(SEED_SRC, /file-editor 精确定位/, 'file-reader 描述恢复引用 file-editor')
  })
})

describe('TC-RESTORE-003…005 引擎面恢复（W4/W6/W7/W9）', () => {
  test('TC-RESTORE-003 registry：handler / 轻写登记恢复；文件物理存在', () => {
    assert.match(REGISTRY_SRC, /'file-writer':/, 'registry handlers 必须含 file-writer')
    assert.match(REGISTRY_SRC, /'file-editor':/, 'registry handlers 必须含 file-editor')
    assert.match(REGISTRY_SRC, /'file-writer': 'workspace-light-write'/, 'LIGHT_WRITE_BUILTINS 恢复 file-writer')
    assert.match(REGISTRY_SRC, /'file-editor': 'workspace-light-write'/, 'LIGHT_WRITE_BUILTINS 恢复 file-editor')
    assert.equal(existsSync(join(MAIN_ROOT, 'agent/skills/file-writer.ts')), true, 'file-writer.ts 必须存在')
    assert.equal(existsSync(join(MAIN_ROOT, 'agent/skills/file-editor.ts')), true, 'file-editor.ts 必须存在')
    assert.equal(existsSync(join(MAIN_ROOT, 'agent/skills/__tests__/parent-dir-of.test.ts')), true, 'parent-dir-of.test.ts 恢复')
  })

  test('TC-RESTORE-004 act/loop/pseudo-call：摘要分支、阶段守卫、白名单全恢复', () => {
    assert.match(ACT_SRC, /tool === 'file-writer'/, 'act.ts 摘要分支恢复')
    assert.match(ACT_SRC, /tool === 'file-editor'/, 'act.ts 摘要分支恢复')
    assert.match(ACT_SRC, /matchForbiddenWritePath/, 'act.ts 阶段守卫恢复按路径检查')
    assert.match(LOOP_SRC, /a\.tool === 'file-writer' \|\| a\.tool === 'file-editor'/, 'loop.ts 阶段产物识别恢复直取 path')
    assert.match(LOOP_SRC, /a\.tool === 'shell'[\s\S]{0,700}matchStageGate/, 'shell 命令 token 提取保留为兜底')
    assert.match(PSEUDO_SRC, /'file-writer'/, 'EXTRA_PSEUDO_TOOLS 恢复 file-writer')
    assert.match(PSEUDO_SRC, /'file-editor'/, 'EXTRA_PSEUDO_TOOLS 恢复 file-editor')
    // matchForbiddenWritePath 恢复
    assert.match(STAGE_GATES_SRC, /export function matchForbiddenWritePath/, '写入类阶段门禁恢复')
    // shell 阶段守卫仍在（shell 仍可能写文件）
    assert.match(STAGE_GATES_SRC, /export function matchForbiddenShellCommand/, 'shell 阶段守卫保留')
  })

  test('TC-RESTORE-005 file-tool-safety：ensureParentDir / parentDirOf 恢复（dirname 实现）', () => {
    const safetySrc = srcStripped('main/agent/skills/file-tool-safety.ts')
    assert.match(safetySrc, /export async function ensureParentDir/, 'ensureParentDir 恢复')
    assert.match(safetySrc, /export function parentDirOf/, 'parentDirOf 恢复')
    assert.match(safetySrc, /dirname\(/, '实现必须用 path.dirname（D249：手工切片只认 /，win32 恒空）')
    assert.doesNotMatch(safetySrc, /split\(['"]\/['"]\)/, '禁止手工切片实现回归')
    assert.match(safetySrc, /resolveWorkspacePath/, 'resolveWorkspacePath 保留')
    assert.match(safetySrc, /isInsideWorkspace/, 'isInsideWorkspace 保留')
    assert.match(safetySrc, /isProtectedPath/, 'isProtectedPath 保留')
  })
})

describe('TC-RESTORE-006 写入引导面（platform-brief / shell 守卫 / 兼容层）', () => {
  test('TC-RESTORE-006a platform-brief win32 写文件指引改 file 工具', () => {
    assert.match(PLATFORM_BRIEF_SRC, /file-reader \/ file-writer \/ file-editor/, 'win32 简报写文件指引改内置工具')
    assert.doesNotMatch(PLATFORM_BRIEF_SRC, /Set-Content（写文件/, 'v0.50.0 Set-Content 写入推荐必须移除')
    assert.doesNotMatch(PLATFORM_BRIEF_SRC, /写文件，自带 UTF-8/, 'Set-Content 写入注释必须移除')
  })

  test('TC-RESTORE-006b shell 文件操作守卫恢复写类拦截（sed/tee/cmdlet）', () => {
    assert.match(SHELL_SRC, /set-content|out-file|add-content/, 'PowerShell 写 cmdlet 引导恢复')
    assert.match(SHELL_SRC, /file-writer/, '守卫引导指向 file-writer')
    assert.match(SHELL_SRC, /case 'sed':/, 'sed 写类拦截恢复')
  })

  test('TC-RESTORE-006c TOOL_DISPLAY 条目转为现役工具（历史标注退役）', () => {
    assert.match(RENDERER_CONST_SRC, /'file-writer': \{/, 'TOOL_DISPLAY 含 file-writer')
    assert.match(RENDERER_CONST_SRC, /'file-editor': \{/, 'TOOL_DISPLAY 含 file-editor')
  })

  test('TC-RESTORE-006d registry 兜底机制保留（幻觉调用人话报错）', () => {
    assert.match(REGISTRY_SRC, /No handler for builtin skill/, 'registry 兜底机制保留')
  })
})

describe('W3 侧核验：permissions.ts PowerShell 宇宙保留（shell 写入兜底合法）', () => {
  test('permissions.ts 四级集合均含 PowerShell cmdlet（冒烟腿）', () => {
    assert.match(PERMISSIONS_SRC, /'get-content'/, '只读白名单含 get-content')
    assert.match(PERMISSIONS_SRC, /\\bset-content\\b/, '轻写含 set-content（兜底通道，不再是引导首选）')
    assert.match(PERMISSIONS_SRC, /\\bremove-item\\b/, '高风险含 remove-item')
    assert.match(PERMISSIONS_SRC, /format-volume/, '拒绝黑名单含 format-volume')
  })
})
