/* ============================================================
 * v0.50.0 详测 — browser 能力补齐（TC-BROW-001…008）
 *
 * 对应文档：docs/versions/v0.50.0/04-system-design.md §2.3 + §三 W7/W8
 *
 * controller 的真实行为只能在 electron 环境（真实 WebContentsView）验证；
 * mac 上能钉死的是「接线存在 + 契约形态 + 类型面完整」：
 *   · IPC 类型面：BrowserAction 含 hover/text/network/download；BrowserArgs 含 maxChars
 *   · controller 源码契约：browserWait 条件轮询 / hover sendInputEvent /
 *     network webRequest 环形缓冲 / download will-download
 *   · skill 层 switch 分支 + UNTRUSTED 包裹
 *   · seed 描述同步（action 枚举 + 新参数）
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs browser-actions
 * ============================================================ */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

// SRC_ROOT = app/src/（ipc.ts 在 shared/ 下，其余在 main/ 下）
const SRC_ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
function src(rel: string): string {
  return readFileSync(resolve(SRC_ROOT, rel), 'utf-8')
}

const IPC_SRC = src('shared/types/ipc.ts')
const CONTROLLER_SRC = src('main/browser/controller.ts')
const SKILL_SRC = src('main/agent/skills/browser.ts')
const SEED_SRC = src('main/store/seed.ts')

describe('TC-BROW 类型面（BrowserArgs 扩展）', () => {
  test('TC-BROW-001 BrowserAction 含 hover / text / network / download', () => {
    for (const action of ["'hover'", "'text'", "'network'", "'download'"]) {
      assert.ok(IPC_SRC.includes(`| ${action}`), `BrowserAction 必须含 ${action}`)
    }
  })

  test('TC-BROW-002 BrowserArgs 含 maxChars（text 截断）+ text/url 条件注释更新', () => {
    assert.match(IPC_SRC, /maxChars\?: number/, 'text 动作需要 maxChars 参数')
  })
})

describe('TC-BROW controller 源码契约', () => {
  test('TC-BROW-003 wait 支持 text / url 条件：轮询 200ms + 60s 上限', () => {
    const region = CONTROLLER_SRC.slice(
      CONTROLLER_SRC.indexOf('export async function browserWait'),
      CONTROLLER_SRC.indexOf('/* ---- eval / console'),
    )
    assert.match(region, /text\?: string/, 'wait 条件必须含 text')
    assert.match(region, /url\?: string/, 'wait 条件必须含 url')
    assert.match(region, /innerText|textContent/, 'text 条件探测页面正文')
    assert.match(region, /new RegExp/, 'url 通配需转正则匹配')
    assert.match(region, /await sleep\(200\)/, '轮询间隔 200ms')
    assert.match(region, /60_000/, 'timeout 上限 60s')
    assert.match(region, /requireAgentControl/, 'wait 走归属仲裁')
  })

  test('TC-BROW-004 hover：定位元素 → getBoundingClientRect → sendInputEvent', () => {
    assert.match(CONTROLLER_SRC, /export async function browserHover/)
    const region = CONTROLLER_SRC.slice(
      CONTROLLER_SRC.indexOf('export async function browserHover'),
      CONTROLLER_SRC.indexOf('export async function browserText'),
    )
    assert.match(region, /locateSnippet/, 'hover 复用定位仲裁（ref > selector > text）')
    assert.match(region, /getBoundingClientRect/, '取元素中心坐标')
    assert.match(region, /type: 'mouseEnter'/, 'sendInputEvent mouseEnter')
    assert.match(region, /type: 'mouseMove'/, 'sendInputEvent mouseMove')
  })

  test('TC-BROW-005 text：document.body.innerText 截断 + maxChars 上限', () => {
    const region = CONTROLLER_SRC.slice(
      CONTROLLER_SRC.indexOf('export async function browserText'),
      CONTROLLER_SRC.indexOf('export function browserNetworkLogs'),
    )
    assert.match(region, /document\.body\.innerText/, '正文读取')
    assert.match(region, /maxChars = 4000/, '默认 4000')
  })

  test('TC-BROW-006 network：webRequest onCompleted/onErrorOccurred + 环形缓冲 200', () => {
    assert.match(CONTROLLER_SRC, /export function browserNetworkLogs/)
    const region = CONTROLLER_SRC.slice(
      CONTROLLER_SRC.indexOf('function ensureSessionHooks'),
      CONTROLLER_SRC.indexOf('/** 每 wc 一次性挂 console'),
    )
    assert.match(region, /webRequest\.onBeforeRequest/, 'durationMs 需要起始时间')
    assert.match(region, /webRequest\.onCompleted/, '完成请求记录')
    assert.match(region, /webRequest\.onErrorOccurred/, '失败请求记录')
    assert.match(region, /NETWORK_CAP = 200/, '环形缓冲 200')
    assert.match(region, /resourceType/, '记录 resourceType')
    assert.match(region, /durationMs/, '记录 durationMs')
  })

  test('TC-BROW-007 download：session will-download 感知 + 环形缓冲 50', () => {
    assert.match(CONTROLLER_SRC, /export function browserDownloadLogs/)
    assert.match(CONTROLLER_SRC, /will-download/, '下载感知钩子')
    assert.match(CONTROLLER_SRC, /DOWNLOAD_CAP = 50/, '环形缓冲 50')
    assert.match(CONTROLLER_SRC, /state: 'started'/, '记录下载状态')
  })
})

describe('TC-BROW skill 层与 seed 同步（W8）', () => {
  test('TC-BROW-008 browser.ts skill switch 新增五个分支', () => {
    for (const c of ["case 'hover'", "case 'text'", "case 'network'", "case 'download'"]) {
      assert.ok(SKILL_SRC.includes(c), `browser.ts 必须含 ${c} 分支`)
    }
    // wait 分支透传 text / url 条件
    const waitRegion = SKILL_SRC.slice(
      SKILL_SRC.indexOf("case 'wait'"),
      SKILL_SRC.indexOf("case 'hover'"),
    )
    assert.match(waitRegion, /text: args\.text/, 'wait 分支必须透传 text')
    assert.match(waitRegion, /url: args\.url/, 'wait 分支必须透传 url')
  })

  test('TC-BROW-008 text 分支 UNTRUSTED 包裹（与 snapshot 同款安全约定）', () => {
    const textRegion = SKILL_SRC.slice(
      SKILL_SRC.indexOf("case 'text'"),
      SKILL_SRC.indexOf("case 'network'"),
    )
    assert.match(textRegion, /UNTRUSTED PAGE CONTENT/, '网页正文是不可信数据，必须包裹')
    assert.match(textRegion, /END UNTRUSTED PAGE CONTENT/)
  })

  test('TC-BROW-008 seed browser 描述含新动作 + inputSchema 枚举同步', () => {
    const browserRegion = SEED_SRC.slice(
      SEED_SRC.indexOf("id: 'S-core.browser'"),
      SEED_SRC.indexOf("id: 'S-core.task-complete'"),
    )
    for (const kw of ['hover', 'text', 'network', 'download', 'wait']) {
      assert.match(browserRegion, new RegExp(`'${kw}'`), `seed inputSchema action 枚举必须含 ${kw}`)
    }
    assert.match(browserRegion, /maxChars/, 'seed 描述必须含 maxChars 参数')
  })
})
