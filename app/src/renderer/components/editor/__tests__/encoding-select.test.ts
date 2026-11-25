/* ============================================================
 * v0.49.0（F-C2）—— 查看器手动选码接线契约
 *
 * 载体约束：EditorPanel / fsSlice 顶层依赖 React / store 实例化链，
 * Node 下不实例化，本套件只做源码契约 + 资源齐平（与 open-doc-wiring 同一体例）。
 *
 * 判据（纪律㉝：判据真的在判）：
 *  ① EditorPanel 状态条必须是 <select>（data-testid=encoding-select），
 *     onChange 走 fsSlice.reopenDocWithEncoding，候选含 GBK/Big5 等，不含 binary；
 *  ② fsSlice.reopenDocWithEncoding 必须拒绝 dirty 文档重载（绝不静默丢弃缓冲区），
 *     且必须以 (path, encoding) 双参走 ark.fs.readText；
 *  ③ i18n 四语言 editor.encoding.* 键位齐平。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs encoding-select
 * ============================================================ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripComments } from '@shared/utils/source-guard'

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), 'utf-8')

test('TC-ENC-001 EditorPanel 状态条编码段必须是下拉且走 reopenDocWithEncoding', () => {
  const src = stripComments(read('../EditorPanel.tsx'))
  assert.match(src, /data-testid=\{?"encoding-select"\}?/, '编码段必须是可交互 select（UI 验收锚点）')
  assert.match(src, /reopenDocWithEncoding\(path,\s*e\.target\.value/, 'onChange 必须走 fsSlice 手动选码 action')
  assert.match(src, /value:\s*'gbk'/, '候选必须含 GBK（本版本目标场景）')
  assert.match(src, /value:\s*'big5'/, '候选必须含 Big5')
  assert.doesNotMatch(src, /value:\s*'binary'/, '候选不得含 binary（选它没有意义）')
  // EOL 段保留：组合文案的 EOL 部分仍以编码 · EOL 形式展示
  assert.match(src, /encodingLabel/, 'EOL 文案必须继续复用 encodingLabel（不得再造第二套）')
})

test('TC-ENC-002 fsSlice.reopenDocWithEncoding 拒绝 dirty 重载且以双参读盘', () => {
  const src = stripComments(read('../../../store/slices/fsSlice.ts'))
  assert.match(src, /reopenDocWithEncoding/, 'action 必须存在')
  // 定位 action 主体（跳过 Pick 认领与注释里的首个提及）
  const declIdx = src.indexOf('reopenDocWithEncoding: async (path, encoding)')
  assert.ok(declIdx > 0, 'reopenDocWithEncoding 必须是 async (path, encoding) 形态的 action 实现')
  const body = src.slice(declIdx, declIdx + 2000)
  assert.match(body, /current\.dirty \|\| current\.saveState === 'saving'/, 'dirty / 保存中必须拒绝重载')
  assert.match(body, /ark\.fs\.readText\(path,\s*encoding\)/, '必须以 (path, encoding) 双参走 fs:read-text')
  assert.match(body, /putInitialText\(path, res\.content\)/, '成功后必须替换交接缓存')
})

test('TC-ENC-003 主进程 fs:read-text 透传 encodingOverride（手动选码到达探测层）', () => {
  const src = stripComments(read('../../../../main/ipc/fs.ts'))
  assert.match(src, /encodingOverride:\s*encoding/, 'fs:read-text 必须把手动编码透传给 readText')
  const preload = read('../../../../preload/index.ts')
  assert.match(preload, /invokeFs\('fs:read-text',\s*path,\s*encoding\)/, 'preload 必须双参转发')
})

test('TC-ENC-004 i18n 四语言 editor.encoding.* 键位齐平', () => {
  for (const locale of ['zh', 'en', 'ja', 'ko']) {
    const json = JSON.parse(read(`../../../../renderer/i18n/locales/${locale}.json`)) as {
      editor: { encoding?: { title?: string; dirtyBlocked?: string } }
    }
    assert.ok(json.editor.encoding, `${locale}: editor.encoding 块缺失`)
    assert.ok(json.editor.encoding.title, `${locale}: editor.encoding.title 缺失`)
    assert.ok(json.editor.encoding.dirtyBlocked, `${locale}: editor.encoding.dirtyBlocked 缺失`)
  }
})
