/* ============================================================
 * ArkWork — Shared Types: IPC Channels
 * 设计文档 §8.4
 * ============================================================ */
import type { Task, TaskInput, TaskConfig, TaskStatus, PlanItem, PlanItemStatus, PlanItemSource } from './task'
import type { ReActEvent, ReActStep } from './react'
import type { TaskProgress } from './progress'
import type {
  MemoryItem,
  MemoryTogglePatch,
  MemoryEditPatch,
  CompressOpts,
  CompressResult,
  PendingEntry,
  UserProfile,
  ArchiveHit,
  CuratedSnapshot,
  ConvertSource,
  ConvertToSkillResult,
  ConvertToKbResult,
  L2Memory,
} from './memory'
import type { Agent, Skill, McpServer, LlmModel, LlmProviderKind, SkillSource } from './agent'
import type { Automation, KnowledgeBase } from './conversation'
import type { PermissionMode, ResolvedRules, PermissionDecision, PermissionRuleEntry, PermissionRuleBehavior } from './permission'
// v0.32.0：Workbench Profile（插件模式）
import type {
  ActivationReport,
  CompositionSnapshot,
  ProfileSummary,
  SlotEntry,
  SlotKind,
  ValidationReport,
  WorkbenchProfile,
} from './profile'
// v0.33.0：插件包（插件插拔能力的载荷类型）
import type { PluginRuntimeStatus, PluginSource, PluginSummary } from './plugin'
// v0.30.0：TaskGraph（任务面板 IPC 的载荷类型）
import type {
  GraphResult,
  GraphSnapshot,
  MetricsSnapshot,
  NodeChange,
  NodeLayer,
  NodeStatus,
  PlanApproval,
  PolicyBlock,
  ReplanPatch,
  TaskGraph,
  TaskNode,
  Tier,
} from './graph'
// v0.31.0 B2：编辑器文件能力的类型真源（shared/types/fs）
import type {
  FsBatchEvent,
  ListPathsResult,
  ReadTextResult,
  TextEncoding,
  TextProbe,
  WatchState,
  WriteTextRequest,
  WriteTextResult,
} from './fs'

/** IPC 通道命名约定：{domain}:{action} */

/** v0.8.1：工具执行确认请求（Main → Renderer 推送，美观浮层展示） */
export interface ToolConfirmRequest {
  requestId: string
  /** 工具显示名（如「运行命令」） */
  skillName: string
  /** 要执行的命令原文（shell 场景） */
  command?: string
  /** 命令执行目录（shell 场景，一般为工作区根目录） */
  cwd?: string
  /** 人类可读的影响说明列表 */
  impacts: string[]
  /** 风险评估：low / medium / high */
  risk: 'low' | 'medium' | 'high'
  /** 其他工具的参数摘要（非 shell 场景） */
  argsSummary?: string
  taskId?: string
}

/**
 * v0.14.0 Task 6：确认回传原因。
 *  - 'allowed' → 用户点击「允许执行」
 *  - 'denied' → 用户显式点击「拒绝」（唯一的「用户拒绝」来源）
 *  - 'dismissed' → Esc / 点击背景关闭对话框（不是拒绝）
 */
export type ConfirmRespondReason = 'allowed' | 'denied' | 'dismissed'

/* ---- task ---- */
export const TaskChannel = {
  List: 'task:list',
  Get: 'task:get',
  Create: 'task:create',
  Update: 'task:update',
  Delete: 'task:delete',
  Run: 'task:run',
  Pause: 'task:pause',
  Resume: 'task:resume',
  Cancel: 'task:cancel',
  Step: 'task:step',           // Main → Renderer 推送 ReAct 步骤
  // v0.27.0 R1：流式文本增量（Main → Renderer 推送；渲染加速通道，非数据源）
  TextDelta: 'task:text-delta',
  // v0.14.0 Task 4：按工具维度的进度聚合（per-requestId）
  Progress: 'task:progress',
  ProgressClear: 'task:progress:clear',
} as const

/**
 * v0.31.0 B1：流式增量类型（通道维度）。
 * - `text`      = assistant content（剥离协议标记后的叙述/正文）
 * - `reasoning` = 思考通道（原生 reasoning_content，或文本思考）
 *
 * 为什么与 `scope` 正交而不扩 `scope` 枚举：`scope` 回答"哪条管线"（turn / chat），
 * `kind` 回答"哪条通道"。扩 `scope` 会让管线数 × 通道数变成枚举值的笛卡尔积
 * （未来加"工具参数流式"就要再加 2 个 scope）；加 `kind` 则新增通道零改 `scope`。
 */
export type TextDeltaKind = 'text' | 'reasoning'

/** v0.27.0 R1：流式文本增量负载（task:text-delta 通道；seq 单调递增，乱序由 Renderer 丢弃） */
export interface TaskTextDeltaPayload {
  taskId: string
  /** turn = ReAct 主循环 Reason 阶段；chat = runChatOnce 快速回复 */
  scope: 'turn' | 'chat'
  /** v0.31.0 B1 新增：区分文本通道与思考通道（渲染层缓冲 key 的第三维） */
  kind: TextDeltaKind
  seq: number
  /** 相对上一批次的增量文本（非全量） */
  text: string
}

/** v0.14.0 Task 4：单条工具调用进度（Main → Renderer 推送） */
export interface ToolProgressEvent {
  taskId: string
  /** 同一轮 Reason 共享一个 groupId，便于一次性清理 */
  groupId: string
  requestId: string
  tool: string
  status: 'running' | 'success' | 'failed' | 'cancelled'
  startedAt: number
  finishedAt?: number
  durationMs?: number
  errorMessage?: string
  resultSummary?: string
}

/** 进度清理事件：UI 据此把对应 requestId/groupId 移出渲染队列 */
export interface ToolProgressClearEvent {
  taskId: string
  groupId?: string
}

export interface TaskCreateInput {
  title: string
  text: string
  agentId: string
  skillIds?: string[]
  mcpIds?: string[]
  modelId?: string
  config?: TaskConfig
  /**
   * v0.31.0 C2：标题来源标记。Renderer 常规创建不传（undefined = 可被 LLM 升级）；
   * main 端 automation 置 'user'、delegate 置 'llm'。
   */
  titleSource?: 'user' | 'llm'
}

export interface TaskUpdatePatch {
  id: string
  title?: string
  /**
   * v0.31.0 C2：标题来源标记。renameTask（用户手动改名）传 'user' 锁定；
   * 续聊机械改名直连 update 不带本字段（保留即时反馈且不锁死 LLM 升级）。
   */
  titleSource?: 'user' | 'llm'
  status?: TaskStatus
  agentId?: string
  skillIds?: string[]
  mcpIds?: string[]
  modelId?: string
  config?: TaskConfig
  starred?: boolean
  /** v0.8.0：任务级知识库启用列表 */
  kbIds?: string[]
  /** Task 8：会话级知识库开关 */
  kbEnabled?: boolean
}

/* ---- permission ---- */
/**
 * v0.15.0：权限模型 IPC
 * - getMode / setMode：会话级 PermissionMode 切换
 * - resolveRules：返回四级配置合并后的最终规则（供 UI 调试展示）
 *
 * ★ v0.36.0（F6.1 / P9）新增三条 —— 面板要「逐行来源 + 逐行开关 + 逐行删除」：
 * - listRules：带 scope / enabled / editable 的条目列表
 * - removeRule / setRuleEnabled：只作用于 `local`（其余三级是只读配置文件）
 */
export const PermissionChannel = {
  GetMode: 'permission:getMode',
  SetMode: 'permission:setMode',
  ResolveRules: 'permission:resolveRules',
  AddRule: 'permission:addRule',
  ListRules: 'permission:listRules',
  RemoveRule: 'permission:removeRule',
  SetRuleEnabled: 'permission:setRuleEnabled',
} as const

/** 规则的定位键（原文 + 行为；原文可能同时出现在多张行为表里，故必须带行为） */
export interface PermissionRuleRef {
  rule: string
  behavior: PermissionRuleBehavior
}

export interface PermissionModeEvent {
  taskId?: string
  mode: PermissionMode
}

/* ---- agent / skill / mcp / model ---- */
/**
 * v0.6.0：Agent CRUD（F3）— 新增 add/update/remove 通道
 * 约束：isBuiltin=true 的 agent，update 仅允许改非人格字段，remove 直接抛错。
 */
export const AgentChannel = {
  List: 'agent:list',
  Get: 'agent:get',
  Add: 'agent:add',
  Update: 'agent:update',
  Remove: 'agent:remove',
  ManualOverride: 'agent:manual-override',
} as const

/** Agent 新建输入 — id 与 isBuiltin/version 由后端生成 */
export type AgentAddInput = Omit<Agent, 'id' | 'isBuiltin' | 'version'> & { id?: string }

/**
 * v0.6.0：Skill CRUD（F4/F7）— 新增 add/update/remove/toggle/import/export 通道
 * Skill 持久化为文件夹结构，CRUD 操作后失效 registry 内存缓存。
 */
export const SkillChannel = {
  List: 'skill:list',
  Add: 'skill:add',
  Update: 'skill:update',
  Remove: 'skill:remove',
  Toggle: 'skill:toggle',
  Import: 'skill:import',
  Export: 'skill:export',
  ReadInstruction: 'skill:read-instruction',
} as const

/** Skill 新建输入 — id 由后端生成 */
export type SkillAddInput = Omit<Skill, 'id'> & { id?: string; instructionMdContent?: string }

export interface SkillUpdatePatch {
  id: string
  patch: Partial<Skill>
  instructionMdContent?: string  // 若提供则覆写 SKILL.md
}

/**
 * v0.16.5：Skill 导出结果。
 * - 单内容技能 → { isZip: false, path: <目录>, fileCount }
 * - 多内容技能 → { isZip: true, path: <zip 文件>, fileCount }
 */
export interface SkillExportResult {
  path: string
  isZip: boolean
  fileCount: number
}

/**
 * v0.6.0：MCP Server 管理（F8）— 新增 add/update/remove/connect/disconnect/callTool 通道
 * transport 仅支持 stdio（本期范围）
 */
export const McpChannel = {
  List: 'mcp:list',
  Add: 'mcp:add',
  Update: 'mcp:update',
  Remove: 'mcp:remove',
  Connect: 'mcp:connect',
  Disconnect: 'mcp:disconnect',
  CallTool: 'mcp:call-tool',
  Toggle: 'mcp:toggle',  // 兼容旧版（等价于 update enabled）
} as const

/** MCP Server 新建输入 — id/status/toolCount/tools 由后端生成 */
export type McpAddInput = Omit<McpServer, 'id' | 'status' | 'toolCount' | 'tools'> & { id?: string }

/**
 * v0.6.0：Skill 市场（F10）— search/install 通道
 * v0.15.0：扩展为四标签页市场，支持服务端搜索、分类、分页、排序、详情、评价、收藏。
 */
export const MarketChannel = {
  Search: 'market:search',
  Install: 'market:install',
  Uninstall: 'market:uninstall',
  Detail: 'market:detail',
  Review: 'market:review',
  ToggleFavorite: 'market:toggle-favorite',
  ListSources: 'market:list-sources',
  // 兼容旧入口
  ListInstalled: 'market:list-installed',
} as const

/** v0.15.0：技能市场 6 大分类 */
export type SkillCategory = 'coding' | 'document' | 'data' | 'automation' | 'integration' | 'other'

/** v0.15.0：SkillHub 服务端技能元数据 */
export interface SkillMetadata {
  id: string
  /** 技能名（小写连字符） */
  name: string
  /** 显示名 */
  displayName: string
  /** 简短描述（≤ 200 字） */
  description: string
  /** HTML 描述（搜索高亮用 <mark>） */
  descriptionHtml?: string
  category: SkillCategory
  tags: string[]
  version: string
  author: { name: string; email?: string; url?: string }
  homepage?: string
  repository?: string
  license?: string
  /** 搜索关键词 */
  keywords: string[]
  /** 累计下载 */
  downloads: number
  /** 平均评分 0-5 */
  rating: number
  /** 评分数 */
  ratingCount: number
  createdAt: string
  updatedAt: string
  /** 上下文成本估算 */
  contextCostEstimate: {
    baseline: number
    active: number
    perTurn: number
  }
  /** 兼容性矩阵 */
  compatibility: {
    minArkWorkVersion: string
    os: ('macos' | 'linux' | 'windows')[]
    dependencies: string[]
  }
  /** 来源 */
  source: SkillSource
  /** 是否精选 */
  featured: boolean
  /** 是否已废弃 */
  deprecated: boolean
  /** 本地是否已安装 */
  installed?: boolean
  /** 本地是否已收藏 */
  favorited?: boolean
}

/** v0.15.0：技能评价 */
export interface SkillReview {
  id: string
  skillId: string
  userId: string
  userName: string
  /** 1-5 星 */
  rating: number
  /** ≤ 500 字 */
  comment?: string
  createdAt: string
  updatedAt: string
}

/** v0.15.0：市场源 */
export interface MarketplaceSource {
  id: string
  /** 源名称 */
  name: string
  /** 源类型 */
  type: 'skillhub' | 'github' | 'local' | 'url'
  /** 端点或路径 */
  url: string
  /** 是否启用 */
  enabled: boolean
  /** 是否自动更新 */
  autoUpdate: boolean
}

/** v0.15.0：市场本地持久化状态 */
export interface MarketLocalState {
  installed: Record<string, {
    version: string
    installedAt: string
    source: string
    enabled: boolean
    lastUsedAt?: string | null
    useCount: number
  }>
  favorites: string[]
  recentSearches: string[]
  marketplaces: MarketplaceSource[]
}

/** v0.15.0：市场搜索参数 */
export interface MarketSearchParams {
  query?: string
  categories?: SkillCategory[]
  tags?: string[]
  /** 默认 relevance（搜索时）/ downloads（浏览时） */
  sort?: 'relevance' | 'downloads' | 'rating' | 'updatedAt' | 'createdAt' | 'name'
  cursor?: string | null
  pageSize?: number
  featured?: boolean
}

/** v0.15.0：市场搜索结果（兼容 v0.6.x 旧字段） */
export interface MarketSearchResult {
  id: string
  name: string
  description: string
  tags: string[]
  source: 'builtin' | 'community'
  installed: boolean
  /** v0.6.4：下载量（SkillHub），用于详情展示 */
  downloads?: number
  /** v0.6.4：slug（SkillHub），用于详情查询 */
  slug?: string
  /** v0.15.0：完整元数据（发现/详情页使用） */
  metadata?: SkillMetadata
  /** v0.15.0：服务端返回的命中总数 */
  total?: number
  /** v0.15.0：下一页游标 */
  nextCursor?: string | null
  /** v0.15.0：是否还有更多 */
  hasMore?: boolean
}

export const ModelChannel = {
  List: 'model:list',
  Add: 'model:add',
  Update: 'model:update',
  Remove: 'model:remove',
  Test: 'model:test',
} as const

/* ---- automation / knowledge base ---- */
/**
 * 自动化（Automations）— 触发器驱动的 Agent 自动执行
 * trigger='manual' 由用户手动触发 run；trigger='cron' 由 cronExpr 定时触发（v1 仅持久化表达式，调度留待后续）
 */
export const AutomationChannel = {
  List: 'automation:list',
  Create: 'automation:create',
  Update: 'automation:update',
  Remove: 'automation:remove',
  Run: 'automation:run',
} as const

/** Automation 新建输入 — id / createdAt / lastRun 由后端生成；status 默认 'active' */
export type AutomationCreateInput = Omit<Automation, 'id' | 'createdAt' | 'lastRun' | 'status'> & {
  id?: string
  status?: 'active' | 'paused'
}

export interface AutomationUpdatePatch {
  id: string
  patch: Partial<Automation>
}

/**
 * 知识库（Knowledge Base）— 文件/文件夹索引
 * v1 仅记录路径元数据，向量化检索留待后续版本。
 */
export const KbChannel = {
  List: 'kb:list',
  Add: 'kb:add',
  Remove: 'kb:remove',
  // v0.8.0 F810/F811：导入（带解析进度）/ 重命名 / 重导入 / 检索 / 开关
  Import: 'kb:import',
  Rename: 'kb:rename',
  Reimport: 'kb:reimport',
  Search: 'kb:search',
  SetEnabled: 'kb:set-enabled',
  ImportProgress: 'kb:import-progress',  // Main → Renderer 推送进度
  Changed: 'kb:changed',  // Main → Renderer 推送清单变更
} as const

/** KnowledgeBase 新建输入 — id / addedAt 由后端生成；type/size 可选（后端用 fs.stat 推断） */
export type KbAddInput = Omit<KnowledgeBase, 'id' | 'addedAt' | 'type' | 'size'> & {
  id?: string
  type?: 'file' | 'folder'
  size?: number
}

/** v0.8.0 导入进度（Main → Renderer 推送） */
export interface KbImportProgress {
  name: string
  status: 'parsing' | 'indexing' | 'done' | 'failed'
  chunks?: number
  error?: string
}

/** v0.8.0 检索命中（IPC 返回） */
export interface KbSearchResult {
  hits: Array<{
    chunkId: string
    kbId: string
    kbName: string
    seq: number
    text: string
    score: number
  }>
  total: number
}

/* ---- memory ---- */
export const MemoryChannel = {
  List: 'memory:list',
  Toggle: 'memory:toggle',
  Edit: 'memory:edit',
  Archive: 'memory:archive',
  Compress: 'memory:compress',
  Clear: 'memory:clear',
  Changed: 'memory:changed',  // Main → Renderer 推送变更
  // v0.8.0 L3a 策展记忆
  L3Get: 'memory:l3-get',
  L3Update: 'memory:l3-update',
  L3PendingList: 'memory:l3-pending-list',
  L3PendingApply: 'memory:l3-pending-apply',
  L3PendingDiscard: 'memory:l3-pending-discard',
  // v0.8.0 L4a 用户画像
  L4Get: 'memory:l4-get',
  L4UpdateSynthesis: 'memory:l4-update-synthesis',
  L4DeleteObservation: 'memory:l4-delete-observation',
  L4Rollback: 'memory:l4-rollback',
  // v0.8.0 蒸馏与转化
  DistillAccept: 'memory:distill-accept',
  DistillDismiss: 'memory:distill-dismiss',
  ConvertToSkill: 'memory:convert-to-skill',
  ConvertToKb: 'memory:convert-to-kb',
  // v0.8.0 L3b 档案检索
  ArchiveSearch: 'memory:archive-search',
  // v0.16 Task 7：L2 压缩记忆管理
  L2List: 'memory:l2-list',
  L2Detail: 'memory:l2-detail',
  L2Delete: 'memory:l2-delete',
  L2Merge: 'memory:l2-merge',
  L2Export: 'memory:l2-export',
} as const

/** v0.15.x：按需上下文估算结果（与 context_size_report 事件同口径） */
export interface ContextEstimateResult {
  taskId: string
  payloadTokens: number
  budget: number
  breakdown: {
    systemTokens: number
    messagesTokens: number
    toolsTokens: number
    memoryInjectionTokens?: number
  }
  modelContextWindow: number
}

/* ---- context breakdown（Task 6：上下文占比可视化与下钻）---- */
export const ContextChannel = {
  Estimate: 'context:estimate',
  GetBreakdown: 'context:get-breakdown',
  RemoveItem: 'context:remove-item',
  ClearCategory: 'context:clear-category',
} as const

/** 上下文分类 */
export type ContextCategory = 'system' | 'files' | 'tools' | 'messages' | 'mcp' | 'skills' | 'other'

/** 单条明细项 */
export interface ContextDetail {
  id: string
  label: string
  /** 展示类型：file / tool / sub-agent / skill-instruction / message / system-prompt / memory-injection / mcp */
  type: string
  tokenCount: number
  removable: boolean
  data?: unknown
}

/** 分类汇总行 */
export interface ContextBreakdownItem {
  category: ContextCategory
  label: string
  tokenCount: number
  /** 相对 maxTokens（上下文预算）的占比百分比，保留一位小数 */
  percentage: number
  details: ContextDetail[]
}

/** 上下文占比结果 */
export interface ContextBreakdownResult {
  totalTokens: number
  maxTokens: number
  overallPercentage: number
  items: ContextBreakdownItem[]
  remainingTokens: number
}

/* ---- fs ---- */
export const FsChannel = {
  ListFiles: 'fs:list-files',
  // v0.36.0 B11/P1：单层目录懒加载（文件树深层展开）
  ListDir: 'fs:list-dir',
  ReadFile: 'fs:read-file',
  WriteFile: 'fs:write-file',
  StatFile: 'fs:stat-file',
  RevealInFolder: 'fs:reveal-in-folder',
  // v0.15.x Task 3：用户产物目录与 .arkwork 临时目录治理
  GetArtifactsDir: 'fs:get-artifacts-dir',
  SetArtifactsDir: 'fs:set-artifacts-dir',
  CleanArkworkTemp: 'fs:clean-arkwork-temp',
  GetArkworkSize: 'fs:get-arkwork-size',
} as const

export interface FsNode {
  name: string
  path: string
  type: 'file' | 'folder'
  size?: number
  lines?: number
  language?: string
  status?: 'M' | 'A' | 'D' | ' '
  children?: FsNode[]
}

export interface FileContent {
  content: string
  language: string
  size: number
  lines: number
}

/** v0.15.x Task 3：.arkwork 临时文件清理结果 */
export interface FsCleanResult {
  /** 已删除的文件绝对路径列表 */
  cleaned: string[]
  /** 因未过期而跳过的文件列表 */
  skipped: string[]
}

/* ---- settings / secrets ---- */
export const SettingsChannel = {
  Get: 'settings:get',
  Set: 'settings:set',
  GetSecret: 'settings:get-secret',
  SetSecret: 'settings:set-secret',
  PickWorkspace: 'settings:pick-workspace',
} as const

/**
 * v0.32.0：Workbench Profile（插件模式）IPC 通道。
 * 命名沿用 `<domain>:<verb>`；全部为 renderer → main 的 invoke + 一个
 * main → renderer 的 `profile:changed` 广播（切换后让所有窗口同步重挂）。
 */
export const ProfileChannel = {
  List: 'profile:list',
  GetActive: 'profile:get-active',
  Activate: 'profile:activate',
  Snapshot: 'profile:snapshot',
  Validate: 'profile:validate',
  Import: 'profile:import',
  Delete: 'profile:delete',
  Slots: 'profile:slots',
  /* ---- v0.33.0：配置能力（导入文件 / 编辑 / 克隆 / 导出 / 选文件） ---- */
  ImportFile: 'profile:import-file',
  Update: 'profile:update',
  Clone: 'profile:clone',
  Export: 'profile:export',
  PickFile: 'profile:pick-file',
  /** main → renderer：工作台切换完成（含被拒的激活） */
  Changed: 'profile:changed',
} as const

/**
 * v0.33.0：插件注册表通道（插件插拔能力）。
 *
 * 六条 invoke + 一条广播。纪律：**失败不抛**，一律返回带原因的结果对象；
 * 启停/卸载后由 main 重建 `plugin` 来源插槽并广播 `plugin:changed`，
 * renderer 免重启刷新（`refreshPluginSlots()` 是唯一重建入口）。
 */
/* ---------- ★ v0.35.0：代码插件运行期的载荷类型 ---------- */

/** 一个可打开的插件代码视图（渲染层建 Tab 用） */
export interface PluginViewSummary {
  pluginId: string
  source: PluginSource
  viewRef: string
  title: string
  icon?: string
  /** 只允许右侧侧边栏（dock）与浮窗（float） */
  placement: 'dock' | 'float'
  order: number
  /** Host 半是否已激活（未激活点开时会先激活） */
  active: boolean
}

/** 视图打开结果（`plugin:view-open` 的返回） */
export interface PluginViewOpenResult {
  ok: boolean
  reason?: 'not-found' | 'not-activated' | 'permission-denied' | 'no-renderer' | 'bad-args' | 'activation-failed'
  /** 会话 id：Client 半的每一次桥调用都必须带上它（主进程据此绑定 pluginId + 视图） */
  sessionId?: string
  /** iframe 的 src（`arkwork-plugin://…`） */
  url?: string
  title?: string
  /** 失败时的人话原因（纪律⑦） */
  message?: string
}

/** 桥调用白名单方法（Client 半只能调这些；闭集） */
export const PLUGIN_VIEW_METHODS = [
  'ui.ready',
  'ui.resize',
  'ui.theme.get',
  'ui.toast',
  'ui.openPanel',
  'data.request',
  'storage.get',
  'storage.set',
  'host.call', // v0.36.0：转发到 Host 半 ctx.views.onCall 注册表（params = { method, params }）
] as const
export type PluginViewMethod = (typeof PLUGIN_VIEW_METHODS)[number]

/** `plugin:view-call` 的请求/应答 */
export interface PluginViewCallRequest {
  sessionId: string
  method: PluginViewMethod | string
  params?: unknown
}
export interface PluginViewCallResult {
  ok: boolean
  result?: unknown
  error?: { code: string; message: string }
}

/** 运行期诊断载荷 */
export interface PluginRuntimeReport {
  /** 每个插件的健康度（含未激活的 registered 态） */
  items: PluginRuntimeStatus[]
  /** 被同 id 高优先级作用域覆盖的记录（诊断用） */
  shadowed: Array<{ id: string; by: PluginSource }>
  /** 当前打开的视图会话数 */
  openViews: number
}

export const PluginChannel = {
  List: 'plugin:list',
  SetEnabled: 'plugin:set-enabled',
  Uninstall: 'plugin:uninstall',
  Rescan: 'plugin:rescan',
  OpenDir: 'plugin:open-dir',
  ExportSample: 'plugin:export-sample',
  /** main → renderer：插件集合或启停态发生变化（插槽已重建） */
  Changed: 'plugin:changed',

  /* ---------- ★ v0.35.0：代码插件运行期 ---------- */
  /** 运行期诊断（phase / 耗时 / 权限 / 最近错误 / 覆盖关系） */
  RuntimeStatus: 'plugin:runtime-status',
  /** 启用插件贡献的代码视图（渲染层据此建 Tab） */
  Views: 'plugin:views',
  /** 打开一个插件视图 → 签发会话 + 给出 iframe URL */
  ViewOpen: 'plugin:view-open',
  /** 关闭视图会话 */
  ViewClose: 'plugin:view-close',
  /** Client 半 → 宿主的**白名单桥调用** */
  ViewCall: 'plugin:view-call',
  /** Client 半 → 宿主的事件上行（如 `ui.ready`） */
  ViewEvent: 'plugin:view-event',
  /** 新建插件脚手架 */
  Scaffold: 'plugin:scaffold',
  /** 迁移对账（死条目清理 / 旧值映射） */
  MigrateCheck: 'plugin:migrate-check',
  /** main → renderer：某个插件的运行期状态变化 */
  RuntimeChanged: 'plugin:runtime-changed',
  /** main → renderer：给某视图会话推事件（Host 半 `renderer.post` 的下游） */
  ViewPost: 'plugin:view-post',
  /** main → renderer：插件试图打开/聚焦某个视图（模型侧控制工具用） */
  ViewOpenRequest: 'plugin:view-open-request',

  /* ---------- ★ v0.36.0：安装 / 命令 ---------- */
  /** 安装插件包（.zip）；无 zipPath 时弹文件选择框 */
  InstallZip: 'plugin:install-zip',
  /** 列出某插件（或全部）贡献的命令（QuickAction 与插件详情共用） */
  ListCommands: 'plugin:list-commands',
  /** 触发一条插件命令（supervisor 直发 host/emit，delivered=0 即报错） */
  RunCommand: 'plugin:run-command',
} as const

/* ============================================================
 * ★ v0.36.0：插件安装 / 命令 IPC 载荷
 * ============================================================ */

/** 安装结果（install-zip 出参；errors 为设计文档 §3.4 五枚举之一） */
export interface PluginInstallZipResult {
  ok: boolean
  /** 未传 confirmed（首次）时返回预览，等用户确认后带 confirmed:true 再调一次 */
  needsConfirm?: boolean
  /** needsConfirm 时的清单预览（校验通过的插件才走到这步） */
  manifest?: {
    id: string
    name: string
    version: string
    author?: string
    description?: string
  }
  /** needsConfirm 时的能力/权限预告（安装确认弹窗展示用） */
  capabilities?: string[]
  permissions?: string[]
  /** needsConfirm 段回带用户已选的包路径；确认段必须原样传回 ——
   *  否则 IPC 层见 zipPath 为空会再弹一次文件选择框（D222） */
  zipPath?: string
  /** 已存在同 id 且版本相同 → 需 overwrite 才覆盖 */
  alreadyExists?: boolean
  /** 安装成功后的 id */
  id?: string
  /** 失败错误码（人话 message 并行给出） */
  error?: string
  message?: string
}

/** 命令条目（list-commands 出参行） */
export interface PluginCommandEntry {
  pluginId: string
  pluginName: string
  id: string
  title: string
  icon?: string
  /** 当前插件是否可用（enabled 且校验通过） */
  runnable: boolean
}

/** v0.4.0：主题三态（浅色 / 深色 / 跟随系统） */
export type ThemeMode = 'light' | 'dark' | 'system'

/** v0.8.0 / v0.15.0：记忆系统配置（L1 自动压缩阈值与开关 + 上下文压缩参数 + 记忆文件层级） */
export interface MemoryConfig {
  /** 自动压缩总开关（默认 true） */
  autoCompress: boolean
  /** 触发自动压缩的 token 阈值（默认 24000，v0.15.0 后由 compaction 阈值体系替代） */
  compressThreshold?: number
  /** v0.15.0：项目记忆文件总大小上限（字节，默认 32768） */
  projectDocMaxBytes?: number
  /** v0.15.0：是否启用模块级 MEMORY.md 按需加载 */
  moduleMemory?: boolean
  /** v0.15.0：是否启用 MEMORY.override.md 临时覆盖 */
  overrideEnabled?: boolean
}

/** v0.15.0：权限配置段 */
export interface PermissionSettings {
  /** 默认权限模式 */
  defaultMode: PermissionMode
  /** 静默放行规则 */
  allow: string[]
  /** 触发确认规则 */
  ask: string[]
  /** 永远优先的拒绝规则 */
  deny: string[]
  /** 额外允许访问的目录 */
  additionalDirectories: string[]
  /** 追加到默认 PROTECTED_PATHS 的额外受保护路径 */
  protectedPaths: string[]
}

/** v0.15.0：shell 执行约束配置段 */
export interface ShellSettings {
  /** 默认超时（默认 30000） */
  defaultTimeoutMs: number
  /** 最大超时（默认 300000） */
  maxTimeoutMs: number
  /** 标准输出最大字节（默认 1048576） */
  maxStdoutBytes: number
  /** 标准错误最大字节（默认 262144） */
  maxStderrBytes: number
  /** doom_loop 触发阈值（默认 3） */
  doomLoopThreshold: number
  /** doom_loop 滑动窗口毫秒（默认 60000） */
  doomLoopWindowMs: number
}

/** v0.15.0：Agent 工具调用预算配置段 */
export interface AgentSettings {
  /** 单次 Turn 总工具预算（默认 25） */
  maxIterations: number
}

/** v0.15.0：上下文压缩配置段 */
export interface CompactionSettings {
  /** 自动压缩总开关 */
  auto: boolean
  /**
   * 自动压缩窗口配置
   * - 'auto'：按模型上下文窗口自动计算
   * - 数字：自定义模型最大 tokens
   * - 字符串：如 "500k" / "1M"
   */
  autoCompactWindow: 'auto' | number | string
  /** AutoCompact 缓冲 tokens（默认 13000） */
  buffer: number
  /** 压缩后保留近期原始上下文的 tokens（默认 15000） */
  keepTokens: number
  /** 摘要输出上限 tokens（默认 4000） */
  maxSummaryTokens: number
  /** prune 阶段保护最近 N tokens 的工具输出（默认 40000） */
  pruneProtect: number
  /** prune 阶段最低裁剪量，低于此值不执行（默认 20000） */
  pruneMinimum: number
  /** 连续失败熔断阈值（默认 3） */
  maxConsecutiveFailures: number
  /** 摘要模板（默认 five-segment） */
  summaryTemplate: 'five-segment' | string
}

/** v0.29.0：界面语言（zh/en/ja/ko 四语言） */
export type Locale = 'zh' | 'en' | 'ja' | 'ko'

export const SUPPORTED_LOCALES: Locale[] = ['zh', 'en', 'ja', 'ko']

/* ============================================================
 * ★ v0.47.0：指令源发现（AGENTS.md · Codex 兼容）
 * 设计文档：docs/versions/v0.47.0/04-system-design.md §二/§三 W4
 * ============================================================ */

/** 指令源层级（与 main/agent/instruction-sources.ts 的 InstructionScope 对齐） */
export type InstructionSourceScope = 'codex-global' | 'arkwork-global' | 'project-chain'

/** 指令源摘要（只回元数据，不回正文 —— 防大文件整段进渲染层） */
export interface InstructionSourceSummary {
  scope: InstructionSourceScope
  path: string
  /** 项目链源相对工作区的路径；全局源为 null */
  relPath: string | null
  bytes: number
  truncated: boolean
}

/** 指令源发现报告（settings:instruction-sources 出参） */
export interface InstructionSourcesReport {
  workspaceDir: string
  sources: InstructionSourceSummary[]
  mergedBytes: number
  budgetExhausted: boolean
  /** 合并预算（字节，对齐 Codex project_doc_max_bytes 默认 32KiB） */
  budgetBytes: number
}

export interface AppSettings {
  workspaceDir: string
  defaultModelId: string
  defaultAgentId: string
  /** v0.4.0：扩展为三态，默认 'dark' */
  theme: ThemeMode
  /** v0.29.0：界面语言（缺省时由启动决策流决定：全新安装跟随系统，存量用户保持 zh） */
  language?: Locale
  /** v0.8.0：记忆系统配置（缺省走默认值） */
  memory?: MemoryConfig
  /** Task 8：全局知识库总开关（缺省 true）。关闭后 kb_query 不再注入上下文。 */
  kbEnabled?: boolean
  /** v0.15.0：权限模型配置 */
  permissions?: PermissionSettings
  /** v0.15.0：shell 执行约束 */
  shell?: ShellSettings
  /** v0.15.0：Agent 工具调用预算 */
  agent?: AgentSettings
  /** v0.15.0：上下文压缩配置 */
  compaction?: CompactionSettings
  /**
   * 用户产物默认输出目录（文档、代码、测试、手册等）。
   * 空字符串表示使用默认 {workspaceDir}/docs。
   * 设置后不得指向 .arkwork 目录（Agent 自身内容区域）。
   */
  artifactsDir?: string
  /**
   * v0.36.4（PERF-1）：性能模式三态。
   * - 'auto'（缺省）：按 GPU 状态自动判定（软件渲染/VM 漏判修补后仍走自动）；
   * - 'on'：强制性能降级（抑制连续动画 + 流式攒批放大）——低配 VM 用户可直接在设置页开启；
   * - 'off'：强制关闭降级（自动判定误判时的逃生门）。
   */
  perfMode?: 'auto' | 'on' | 'off'
  /**
   * v0.36.4（D120）：旁路轻量模型 id（OpenCode small_model 同款）。
   * 用于任务标题等高频低价值旁路 LLM 调用；空 = 用任务自身模型（行为不变）。
   * 本地大模型（如 27B 思考模型）场景下，指到 0.6b/4b 级小模型可秒级返回。
   */
  lightweightModelId?: string
  /**
   * v0.39.0（F1）：规划模型 id —— 规划通道（Planner Pass）专用的独立 LLM 回合。
   * 空 = 与任务同模型（默认，行为不变）；
   * 想复刻 Cline「Plan 用强模型、Act 用快模型」时可以在这里指向另一个模型。
   * 刻意**不提供 UI**： Planning 质量优于命中率的场合才配，属高级配置。
   */
  plannerModelId?: string
}

/** 本地 keychain 风格的密钥表（按 key 存字符串） */
export type SecretKeys = Record<string, string>

/* ---- theme ---- */
/** v0.4.0：系统主题变化广播（Main → Renderer） */
export const ThemeChannel = {
  Apply: 'theme:apply',                  // Renderer → Main：同步原生界面
  SystemChanged: 'theme:system-changed', // Main → Renderer：系统主题变化
} as const

/** 系统实际主题（'system' 解析后的结果） */
export type ResolvedTheme = 'light' | 'dark'

/** 测试模型连通性的请求 */
export interface TestModelRequest {
  kind: LlmProviderKind
  baseURL?: string
  apiKey?: string
  modelId: string
}

/** 测试模型连通性的结果 */
export interface TestModelResult {
  ok: boolean
  message: string
  models?: string[]
}

/* ---- log ---- */
export const LogChannel = {
  Append: 'log:append',         // Main → Renderer 推送日志
  List: 'log:list',
} as const

/* ---- router（v0.14.0 Task 2）---- */
/** chat/task 分流判定 — Composer 在发送前调用 */
export const RouterChannel = {
  Classify: 'route:classify',
} as const

/** 'route:classify' 入参 */
export interface RouteClassifyRequest {
  input: string
  ctx?: { hasTools?: boolean; lastTurnKind?: 'chat' | 'task' }
}

/** 'route:classify' 返回 */
export interface RouteClassifyDecision {
  kind: 'chat' | 'task'
  reason: string
  latencyMs: number
}

export interface LogEntry {
  ts: number
  level: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR'
  /** v0.14.0 Task 2：新增 Router（chat/task 分流判定） */
  source: 'LLM' | 'Tool' | 'Memory' | 'Agent' | 'KB' | 'System' | 'Router'
  message: string
  taskId?: string
}

/* ---- v0.14.0 Task 11：bugfix 技能（目标驱动多轮续跑） ---- */

/** v0.18.0：PlanItem 六态变更推送（Main → Renderer，经 `task:plan-item-status-changed` 通道）。
 *  字段在 v0.14.0 基础上固化并扩展：
 *  - index / fromStatus / source / reason / ts_iteration / version 为新增；
 *  - 老字段 taskId / planItemId / status / ts 保留；note 字段废弃，迁到 reason。
 *  - 完整对照表见 docs/versions/v0.18.0/03-system-design.md §4.3.1。
 */
export interface PlanItemStatusChanged {
  /** 任务 ID（T-YYYYMMDD-XXXXXX） */
  taskId: string
  /** PlanItem 稳定 ID（旧数据由迁移层补齐） */
  planItemId: string
  /** 冗余字段：planItem 在 planItems 数组中的位置，避免客户端再 O(n) 查找 */
  index: number
  /** 变更前状态（用于 reconcile 比对） */
  fromStatus: PlanItemStatus
  /** 变更后状态 */
  status: PlanItemStatus
  /** 该项状态变更的来源（Main 端唯一写入） */
  source: PlanItemSource
  /** 失败原因 / LLM comment 等可选说明 */
  reason?: string
  /** Main 端单调递增版本号（同一 task 内每次 plan-item-status-changed 自增） */
  version: number
  /** 引擎迭代编号（便于调试 act-failure-iterN 等触发链路） */
  ts_iteration?: number
  /** ms 时间戳（Main 端 Date.now()） */
  ts: number
}

/** v0.18.0：planItems 整对象快照（兜底专用，与 patch 通道分开，避免队列交叉）。
 *  触发场景：
 *  - Renderer 主动 invoke('task:plan-list-snapshot', taskId)；
 *  - Main 端在 plan-regen 后主动广播；
 *  - Renderer 检测到 patch.version 落后差距 ≥ 5 时自动 fallback（见 store.ts reconcile 规则）。
 */
export interface PlanItemListSnapshotPayload {
  taskId: string
  planItems: PlanItem[]
  /** Main 端单调递增版本号，与 patch 共用同一计数 */
  version: number
  ts: number
}

/* ============================================================
 * v0.37.0：TaskLedger（任务清单唯一真相源）
 * 设计文档：docs/versions/v0.37.0/04-system-design.md §2 / §7
 * ============================================================ */

/** 清单项状态（与 main/agent/ledger/types.ts 的 LedgerItemStatus 同构，供 Renderer 只读消费） */
export type LedgerItemStatusView =
  | 'pending'
  | 'running'
  | 'paused'
  | 'blocked'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled'
  | 'skipped'

/** UI 只读的清单项投影（不含可变入口） */
export interface LedgerItemView {
  id: string
  text: string
  status: LedgerItemStatusView
  parentId: string | null
  acceptance: string[]
  note?: string
  attempts: number
  completedAt?: number
  /** 所属任务轮次（v0.43.0 · R4）；旧账本无该字段 → 归一 1 */
  round?: number
}

/** UI 只读的账本快照 */
export interface LedgerSnapshotView {
  taskId: string
  /**
   * 当前任务轮次（v0.43.0 · R4）：plan-commit 含新建项时 +1。
   * 「本轮任务」Tab 的唯一判据来源 —— 账本是唯一真相源，
   * 面板不再依赖 `graph 行 ↔ planItems` 的 id 对位（该对位在结构对账后会断链）。
   */
  round?: number
  /** chat / plan / spec —— **由模型自选**，UI 只展示不提供选择 */
  mode: 'chat' | 'plan' | 'spec'
  modeReason: string
  modeBy: 'model' | 'engine'
  revision: number
  updatedAt: number
  items: LedgerItemView[]
  /** 恢复点人话提示（中断后续聊显示） */
  resumeHint?: string
  hasResumePoint: boolean
  /** 未收口项数量（完成门禁与 UI 徽标共用） */
  openCount: number
}

/** v0.39.0（D187）：单条清单变更日志（永久审计与 UI 时间线共用同一形状） */
export interface LedgerLogEntryView {
  at: number
  op: string
  itemId?: string
  from?: string
  to?: string
  by: string
  note?: string
}

/** v0.39.0（D187）：清单历史查询返回 */
export interface LedgerHistoryView {
  taskId: string
  /** 最新在前 */
  entries: LedgerLogEntryView[]
  /** 是否有终态归档快照 */
  archived: boolean
  archivedAt?: number
  outcome?: 'completed' | 'failed' | 'cancelled'
  reason?: string
}

export interface LedgerSnapshotPayload {
  taskId: string
  snapshot: LedgerSnapshotView
  version: number
  ts: number
}

/** v0.18.0：用户手动切状态的回执 */
export type PlanItemActionResult =
  | { ok: true; version: number; effectiveStatus: PlanItemStatus }
  | { ok: false; error: { code: 'E_NOT_FOUND' | 'E_INVALID_STATE' | 'E_PERMISSION_DENIED'; message: string } }

/**
 * v0.36.0（F4.2）：并行子 agent 单卡操作回执（取消 / 重试）。
 * 失败一律带人话 message —— 静默失败在这条链路上等于用户点了没反应（纪律⑨）。
 */
export type SubagentActionResult = { ok: true; message?: string } | { ok: false; message: string }

/** bugfix 续跑模式（⌘K 可切换） */
export type BugfixMode = 'multi-attempt' | 'single-attempt'

/** bugfix 终态结果摘要（随 achieved / not-achieved 事件附带） */
export interface BugfixResultSummary {
  /** 最终状态：achieved 达成 / exhausted 路径耗尽 / failed 单轮未达成 */
  status: 'achieved' | 'exhausted' | 'failed'
  /** diff 摘要（git diff --stat 等） */
  diffSummary: string
  /** 最后一次验证的测试输出（截断） */
  testOutput: string
  /** 尝试轮数 */
  attemptCount: number
  /** Given/When/Then 目标 */
  goal: string
}

/** bugfix 进度事件（Main → Renderer，操作岛台实时刷新） */
export interface BugfixProgressEvent {
  taskId: string
  /** 4 阶段：goal-defined → fixing → verifying → achieved / not-achieved */
  phase: 'goal-defined' | 'fixing' | 'verifying' | 'achieved' | 'not-achieved'
  /** 当前尝试序号（1-based；goal-defined 为 0） */
  attempt: number
  /** 当前轮次（1-based；goal-defined 为 0） */
  round: number
  /** 终态阶段携带结果摘要 */
  result?: BugfixResultSummary
  ts: number
}

/* ---- v0.24.1：agent 自主浏览器加载请求 ---- */
export interface BrowserLoadRequest {
  requestId: string
  /** 要加载的完整 URL（本地文件已转为 file://） */
  url: string
}

/* ---- v0.25.0 F2：WebContentsView Tab 元数据（IPC 镜像，不含 view） ---- */
export interface BrowserTabMeta {
  tabId: string
  url: string
  title: string
  favicon?: string
  host: 'dock' | 'window'
  agentDriven: boolean
}

/* ---- v0.26.0 P1：agent 浏览器交互原语（BrowserArgs action 全集，重设计文档 §3.1） ----
 * v0.50.0（W7）：新增 hover / text / network 三个 action（wait 另支持 text/url 条件） */
export type BrowserAction =
  | 'open'
  | 'navigate'
  | 'back'
  | 'forward'
  | 'reload'
  | 'stop'
  | 'snapshot'
  | 'screenshot'
  | 'console'
  | 'click'
  | 'type'
  | 'press'
  | 'scroll'
  | 'select'
  | 'wait'
  | 'hover'
  | 'text'
  | 'network'
  | 'download'
  | 'tabs'
  | 'eval'
  | 'close'

/** browser 工具入参：定位优先级 ref > selector > text */
export interface BrowserArgs {
  action: BrowserAction
  /** snapshot 产出的元素引用（如 e12），导航/reload 后失效 */
  ref?: string
  /** CSS 选择器定位 */
  selector?: string
  /** 可见文本定位（精确匹配优先，退化为包含匹配）；wait 条件：页面 innerText 包含 */
  text?: string
  /** open/navigate/tabs new：URL 或本地路径（相对工作区）；wait 条件：** 通配 URL 匹配 */
  url?: string
  path?: string
  /** type/select：输入值或选项值/选项文本 */
  value?: string
  /** press：按键名（Enter/Tab/Escape/ArrowDown…，支持 ctrl+a 组合） */
  key?: string
  /** scroll：滚动方向 */
  direction?: 'up' | 'down' | 'top' | 'bottom'
  /** scroll：滚动量 px（默认 400） */
  amount?: number
  /** wait/navigate 等超时毫秒 */
  timeoutMs?: number
  /** screenshot：保存路径（省略存 .arkwork/browser-shots/） */
  file?: string
  /** screenshot：同时返回 base64 给多模态模型 */
  returnImage?: boolean
  /** tabs 子命令 */
  subcommand?: 'list' | 'new' | 'select' | 'close'
  /** tabs select/close：目标 Tab id */
  tabId?: string
  /** eval：要执行的 JS 表达式 / 语句 */
  js?: string
  /** console：最多返回条数 */
  limit?: number
  /** text：最多返回字符数（默认 4000） */
  maxChars?: number
}

/* ---- 暴露给 Renderer 的 ark API 完整签名 ---- */
export interface ArkApi {
  task: {
    list: () => Promise<Task[]>
    get: (id: string) => Promise<Task | null>
    create: (input: TaskCreateInput) => Promise<Task>
    update: (patch: TaskUpdatePatch) => Promise<Task>
    delete: (id: string) => Promise<void>
    run: (id: string) => Promise<void>
    pause: (id: string) => Promise<void>
    resume: (id: string) => Promise<void>
    cancel: (id: string) => Promise<void>
    appendMessage: (taskId: string, text: string) => Promise<Task | null>
    listSteps: (taskId: string) => Promise<ReActStep[]>
    onStep: (cb: (step: ReActStep) => void) => () => void
    /** v0.27.0 R1：流式文本增量订阅（渲染加速通道；完整响应仍以 task:step 为准） */
    onTextDelta: (cb: (payload: TaskTextDeltaPayload) => void) => () => void
    /** v0.14.0 Task 4：按工具维度的并行 Act 进度（per-requestId） */
    onProgress: (cb: (progress: ToolProgressEvent) => void) => () => void
    onProgressClear: (cb: (payload: ToolProgressClearEvent) => void) => () => void
    onEvent: (cb: (event: ReActEvent) => void) => () => void
    onStatusChange: (cb: (task: Task) => void) => () => void
    /** v0.18.0：PlanItem 六态变更推送（Main → Renderer） */
    onPlanItemStatusChanged: (cb: (payload: PlanItemStatusChanged) => void) => () => void
    /** v0.18.0：planItems 整对象快照（Main → Renderer，落后兜底） */
    onPlanItemListSnapshot: (cb: (payload: PlanItemListSnapshotPayload) => void) => () => void
    /** v0.18.0：用户手动切状态入口（Renderer → Main） */
    cancelPlanItem: (payload: { taskId: string; planItemId: string }) => Promise<PlanItemActionResult>
    retryPlanItem: (payload: { taskId: string; planItemId: string }) => Promise<PlanItemActionResult>
    markDonePlanItem: (payload: { taskId: string; planItemId: string }) => Promise<PlanItemActionResult>
    /** v0.18.0：Renderer 主动拉取 planItems 整对象（patch 落后兜底） */
    fetchPlanItemList: (taskId: string) => Promise<PlanItem[]>
    /** v0.37.0：拉取任务清单账本快照（唯一真相源，只读） */
    fetchLedgerSnapshot: (taskId: string) => Promise<LedgerSnapshotView | null>
    /** v0.39.0（D187）：清单变更历史（永久日志 + 归档状态） */
    fetchLedgerHistory: (taskId: string, limit?: number) => Promise<LedgerHistoryView | null>
    /** v0.37.0：订阅账本变更（Main → Renderer 单向） */
    onLedgerChanged: (cb: (payload: LedgerSnapshotPayload) => void) => () => void
    /** Task 9：任务侧边栏进度摘要持久化（独立 IPC 通道，避免污染 task:status 主链路） */
    progressSave: (payload: { taskId: string; progress: TaskProgress }) => Promise<void>
    progressLoad: () => Promise<Record<string, TaskProgress> | null>
    /**
     * v0.36.0（F4.2）：取消单个并行子 agent（P5 卡「取消」按钮）。
     * 只中断该子任务，父任务与同批其它子任务不受影响；子任务已终结时 ok:false。
     */
    cancelSubagent: (childTaskId: string) => Promise<SubagentActionResult>
    /**
     * v0.36.0（F4.2）：重试失败的子 agent（P5 卡「重试该子任务」）。
     * 复用 delegate 通道单发目标 —— 产生新的 childTaskId，进度事件照常回到父任务。
     */
    retrySubagent: (payload: {
      parentTaskId: string
      agentId: string
      objective: string
    }) => Promise<SubagentActionResult>
  }
  /** v0.14.0 Task 11：bugfix 技能 — 进度订阅（操作岛台）与模式切换（⌘K） */
  bugfix: {
    onProgress: (cb: (event: BugfixProgressEvent) => void) => () => void
    getMode: () => Promise<BugfixMode>
    setMode: (mode: BugfixMode) => Promise<BugfixMode>
  }
  agent: {
    list: () => Promise<Agent[]>
    get: (id: string) => Promise<Agent | null>
    add: (input: AgentAddInput) => Promise<Agent>
    update: (id: string, patch: Partial<Agent>) => Promise<Agent>
    remove: (id: string) => Promise<void>
    manualOverride: (value?: '@general' | '@coding' | 'auto') => Promise<'@general' | '@coding' | 'auto'>
  }
  skill: {
    list: () => Promise<Skill[]>
    add: (input: SkillAddInput) => Promise<Skill>
    update: (patch: SkillUpdatePatch) => Promise<Skill>
    remove: (id: string) => Promise<void>
    toggle: (id: string, enabled: boolean) => Promise<void>
    importFromDir: (dirPath: string) => Promise<Skill>
    /** v0.16.5：单内容 → 目录；多内容 → zip。返回最终路径与文件数。 */
    exportToDir: (id: string, targetDir: string) => Promise<SkillExportResult>
    readInstruction: (id: string) => Promise<string | null>
  }
  mcp: {
    list: () => Promise<McpServer[]>
    add: (input: McpAddInput) => Promise<McpServer>
    update: (id: string, patch: Partial<McpServer>) => Promise<McpServer>
    remove: (id: string) => Promise<void>
    connect: (id: string) => Promise<McpServer['tools']>
    disconnect: (id: string) => Promise<void>
    callTool: (serverId: string, toolName: string, args: Record<string, unknown>) => Promise<unknown>
    toggle: (id: string, enabled: boolean) => Promise<void>
  }
  market: {
    /** v0.15.0：服务端全文搜索（兼容旧签名：query+tags+page） */
    search: (queryOrParams: string | MarketSearchParams, tags?: string[], page?: number) => Promise<{ results: MarketSearchResult[]; total: number; hasMore: boolean; nextCursor?: string | null }>
    install: (skillId: string) => Promise<Skill | null>
    uninstall: (skillId: string) => Promise<void>
    detail: (skillId: string) => Promise<SkillMetadata | null>
    review: (skillId: string, rating: number, comment?: string) => Promise<SkillReview>
    toggleFavorite: (skillId: string, favorited: boolean) => Promise<void>
    listSources: () => Promise<MarketplaceSource[]>
    listInstalled: () => Promise<MarketSearchResult[]>
    /** v0.15.0：读取本地持久化市场状态（收藏 / 已装 / 源） */
    getLocalState: () => Promise<MarketLocalState>
    addSource: (source: MarketplaceSource) => Promise<MarketplaceSource>
    removeSource: (sourceId: string) => Promise<void>
    // v0.6.1：SkillHub CLI 管理（v0.15.0 后保留兼容）
    checkCli: () => Promise<{ installed: boolean; path?: string; version?: string }>
    installCli: () => Promise<{ installed: boolean; path?: string; version?: string }>
  }
  /** v0.15.0：权限模型 */
  permission: {
    getMode: () => Promise<PermissionMode>
    setMode: (mode: PermissionMode) => Promise<PermissionMode>
    resolveRules: () => Promise<ResolvedRules>
    /**
     * 把一条规则追加写入 .arkwork/settings.local.json。
     * ★ v0.36.0（F6.1 / P9）：第二个参数由 `'allow'` 放宽为完整行为（allow/ask/deny）——
     * 旧名 `scope` 是历史命名（当时只能写 allow），语义一直是「行为」。
     */
    addRule: (rule: string, behavior?: PermissionRuleBehavior) => Promise<void>
    /**
     * ★ v0.36.0（F6.1 / P9）：带**来源与生效态**的规则条目（面板消费的就是它）。
     * 与 `resolveRules` 的分工：`resolveRules` 是「合并后用于评估的集合」，
     * 本方法是「逐条的来源 + 生效态」，两者不可互相替代。
     */
    listRules: () => Promise<PermissionRuleEntry[]>
    /** ★ v0.36.0：删除一条 local 规则（其余作用域只读，主进程会拒绝） */
    removeRule: (req: PermissionRuleRef) => Promise<void>
    /** ★ v0.36.0：开关一条 local 规则的生效态（登记式关停，可再打开） */
    setRuleEnabled: (req: PermissionRuleRef & { enabled: boolean }) => Promise<void>
    /** 会话模式变更推送（Shift+Tab / UI 切换时主进程广播） */
    onModeChanged: (cb: (payload: PermissionModeEvent) => void) => () => void
  }
  model: {
    list: () => Promise<LlmModel[]>
    add: (model: LlmModel) => Promise<void>
    update: (model: LlmModel) => Promise<void>
    remove: (id: string) => Promise<void>
    test: (req: TestModelRequest) => Promise<TestModelResult>
  }
  /** 自动化 — Agent 自动执行规则 */
  automation: {
    list: () => Promise<Automation[]>
    create: (input: AutomationCreateInput) => Promise<Automation>
    update: (id: string, patch: Partial<Automation>) => Promise<Automation>
    remove: (id: string) => Promise<void>
    /** 触发运行：基于 automation 的 agentId / prompt 创建一个新任务 */
    run: (id: string) => Promise<{ taskId: string }>
  }
  /** 知识库 — 文件/文件夹索引 */
  kb: {
    list: () => Promise<KnowledgeBase[]>
    add: (input: KbAddInput) => Promise<KnowledgeBase>
    remove: (id: string) => Promise<void>
    // v0.8.0 F810/F811
    pickFiles: () => Promise<string[]>
    import: (filePaths: string[]) => Promise<{ imported: number; failed: number }>
    rename: (id: string, newName: string) => Promise<void>
    reimport: (id: string) => Promise<{ chunks: number }>
    search: (query: string, kbIds?: string[] | null, limit?: number) => Promise<KbSearchResult>
    setEnabled: (id: string, enabled: boolean) => Promise<void>
    onImportProgress: (cb: (progress: KbImportProgress) => void) => () => void
    onChanged: (cb: () => void) => () => void
  }
  memory: {
    list: (taskId: string) => Promise<MemoryItem[]>
    toggle: (taskId: string, id: string, enabled: boolean) => Promise<void>
    edit: (taskId: string, id: string, content: string) => Promise<void>
    archive: (taskId: string, id: string) => Promise<void>
    compress: (opts: CompressOpts) => Promise<CompressResult>
    clear: (taskId: string) => Promise<boolean>
    onChanged: (cb: (taskId: string) => void) => () => void
    // v0.8.0 L3a 策展记忆
    l3Get: () => Promise<CuratedSnapshot>
    l3Update: (file: 'memory.md' | 'user.md', content: string) => Promise<void>
    l3PendingList: () => Promise<PendingEntry[]>
    l3PendingApply: (modelId?: string) => Promise<{ applied: number; merged: boolean }>
    l3PendingDiscard: (ids?: string[]) => Promise<void>
    // v0.8.0 L4a 用户画像
    l4Get: () => Promise<UserProfile>
    l4UpdateSynthesis: (text: string) => Promise<UserProfile>
    l4DeleteObservation: (id: string) => Promise<UserProfile>
    l4Rollback: (version: number) => Promise<UserProfile>
    // v0.8.0 蒸馏与转化（Task 10：distill-accept / distill-dismiss 已移除——蒸馏全自动）
    convertToSkill: (source: ConvertSource, skillMd: string) => Promise<ConvertToSkillResult>
    convertToKb: (source: ConvertSource) => Promise<ConvertToKbResult>
    // v0.8.0 L3b 档案检索
    archiveSearch: (query: string, limit?: number) => Promise<ArchiveHit[]>
    // v0.16 Task 7：L2 压缩记忆管理
    l2List: (taskId: string) => Promise<L2Memory[]>
    l2Detail: (taskId: string, id: string) => Promise<L2Memory | null>
    l2Delete: (taskId: string, id: string) => Promise<L2Memory[]>
    l2Merge: (taskId: string, ids: string[]) => Promise<L2Memory | null>
    l2Export: (taskId: string, ids?: string[]) => Promise<{ json: string; count: number }>
  }
  fs: {
    listFiles: (taskId?: string) => Promise<FsNode[]>
    /** v0.36.0 B11/P1：单层目录懒加载；子目录 children 恒为 undefined（未加载） */
    listDir: (dirPath: string) => Promise<FsNode[]>
    readFile: (path: string) => Promise<FileContent>
    writeFile: (path: string, content: string) => Promise<void>
    revealInFolder: (path: string) => Promise<void>
    /** v0.9.1：重命名（仅工作区内），返回新路径 */
    rename: (path: string, newName: string) => Promise<{ path: string }>
    /** v0.9.1：删除到系统回收站（可恢复） */
    delete: (path: string) => Promise<void>
    /** v0.15.x Task 3：获取当前用户产物目录 */
    getArtifactsDir: () => Promise<string>
    /** v0.15.x Task 3：设置产物目录（写入 settings.artifactsDir），返回实际产物目录 */
    setArtifactsDir: (dir: string) => Promise<string>
    /** v0.15.x Task 3：手动触发 .arkwork 临时文件清理 */
    cleanArkworkTemp: (maxAgeDays?: number) => Promise<FsCleanResult>
    /** v0.15.x Task 3：获取 .arkwork 目录总大小（字节） */
    getArkworkSize: () => Promise<number>
    /* ---- v0.31.0 B2：编辑器文件能力（04-system-design §5.3） ---- */
    /** v0.45.0（D220）：路径种类轻探测（不读内容；目录 isDir=true，stat-path 对目录会抛错） */
    pathKind: (path: string) => Promise<{ exists: boolean; isDir: boolean }>
    /** 单路径探测（= probeText 的语义化别名） */
    statPath: (path: string) => Promise<TextProbe>
    /** 编码 / EOL / BOM / 只读原因 / 快速哈希探测 */
    probeText: (path: string) => Promise<TextProbe>
    /** 读文本 + probe —— 编辑器打开的唯一入口。v0.49.0（F-C2）：encoding 为手动选码覆盖 */
    readText: (path: string, encoding?: TextEncoding) => Promise<ReadTextResult>
    /**
     * 原子写 + CAS 冲突检测 + 编码保真。
     * 失败时 reject 的 Error 带 `code`（`E_CONFLICT` 等）与 `payload`（ConflictInfo）——
     * 由 shared/utils/fs-error 在 preload 侧还原（Electron 原生不保真 Error 自定义属性）。
     */
    writeText: (req: WriteTextRequest) => Promise<WriteTextResult>
    /** 单文件快速哈希（与 writeText 的 revision 同口径） */
    hashFile: (path: string) => Promise<string>
    /* ---- v0.31.0 B5：文件能力 P1（04-system-design §5.3） ---- */
    /** 新建文件（先落盘再打开，无 Untitled 态 —— J6），返回实际路径 */
    createFile: (parentDir: string, name: string) => Promise<{ path: string }>
    /** 新建文件夹，返回实际路径 */
    createFolder: (parentDir: string, name: string) => Promise<{ path: string }>
    /** 树内拖拽移动 / 重命名（to = 完整目标路径），返回实际路径 */
    move: (from: string, to: string) => Promise<{ path: string }>
    /** 扁平路径清单（QuickOpen 候选；ignore 与 chokidar 共用同一份配置） */
    listPaths: (opts?: { root?: string; limit?: number }) => Promise<ListPathsResult>
    /** 启动监听，返回首个快照（initial.added = 全量首快照） */
    watchStart: (opts?: { root?: string }) => Promise<{ root: string; initial: FsBatchEvent }>
    /** 停止监听 */
    watchStop: () => Promise<void>
    /** 查询监听态（失败横幅的「重试」前判定） */
    watchStatus: () => Promise<WatchState>
    /** 订阅变更批次；返回取消订阅函数（沿用 onAppend 的清理式签名） */
    onBatch: (cb: (e: FsBatchEvent) => void) => () => void
  }
  log: {
    list: (taskId?: string) => Promise<LogEntry[]>
    onAppend: (cb: (entry: LogEntry) => void) => () => void
  }
  /**
   * v0.24.1：agent 自主驱动的内置浏览器。
   * v0.27.0 F12：loadDone / onDidFinishLoad / onDidFailLoad 随 webview 旧轨删除；
   * 加载结算由主进程 waitForLoad 负责，renderer 仅接收通知与地址解析。
   */
  browser: {
    /** 订阅 agent 的 browser.open 请求（用于 dock chrome 同步地址栏 / 激活 Tab） */
    onLoadRequest: (cb: (req: BrowserLoadRequest) => void) => () => void
    /** 地址栏输入 → 完整 URL（本地路径转 file://，基于工作区） */
    resolve: (input: string) => Promise<string>
  }
  /** v0.25.0 F2：WebContentsView 多 Tab 路由（设计文档 §4.4） */
  browserTabs: {
    create: (args?: { url?: string; newTab?: boolean }) => Promise<{ tabId: string }>
    close: (args: { tabId: string }) => Promise<true>
    activate: (args: { tabId: string }) => Promise<true>
    navigate: (args: { tabId: string; url: string }) => Promise<{ ok: boolean; error?: string }>
    setBounds: (args: { tabId: string; rect: { x: number; y: number; width: number; height: number } }) => Promise<true>
    list: () => Promise<BrowserTabMeta[]>
    setAgentDriven: (args: { tabId: string; agentDriven: boolean }) => Promise<true>
    /** v0.25.0 F2 P1：dock → 独立窗口（解决「切标签丢 webContents / 浮窗浏览器不可用」bug） */
    detach: (args: { tabId: string; bounds?: { x: number; y: number; width: number; height: number } }) => Promise<{ windowId: number }>
    /** v0.25.0 F2 P1：独立窗口 → dock */
    attach: (args: { tabId: string }) => Promise<true>
    /** v0.25.0 F2 P1：宿主变化通知（attach/detach 完成后 push；BrowserPanel 收到后立即 setBounds） */
    onHostChanged: (cb: (payload: { tabId: string; host: 'dock' | 'window' }) => void) => () => void
  }
  settings: {
    get: () => Promise<AppSettings>
    set: (patch: Partial<AppSettings>) => Promise<void>
    getSecret: (key: string) => Promise<string | undefined>
    setSecret: (key: string, value: string) => Promise<void>
    pickWorkspace: () => Promise<string | undefined>
    activateWorkspace: (path: string) => Promise<boolean>
    /** v0.47.0：当前工作区的指令源发现（AGENTS.md · Codex 兼容；只回摘要） */
    instructionSources: () => Promise<InstructionSourcesReport>
  }
  /** v0.32.0：Workbench Profile（插件模式 · 垂直工作台） */
  profile: {
    /** 全部可安装工作台（内置 ∪ 用户），含 active 标记 */
    list: () => Promise<ProfileSummary[]>
    /** 当前生效工作台 id（永远有值，必要时回落 wb.base） */
    getActive: () => Promise<{ profileId: string; snapshot: CompositionSnapshot | null }>
    /** 激活（事务性：失败时仍生效的是上一个台） */
    activate: (args: { id: string }) => Promise<ActivationReport>
    /** 当前装配快照 */
    snapshot: () => Promise<CompositionSnapshot | null>
    /** 干跑校验（不改状态）：给导入前的预览用 */
    validate: (args: { raw: unknown }) => Promise<ValidationReport>
    /** 导入一个 manifest（JSON 字面量）并立即激活 */
    import: (args: { raw: unknown; activate?: boolean }) => Promise<{ ok: boolean; report?: ActivationReport; issues: ValidationReport['issues'] }>
    /** 删除用户工作台（内置 / 生效中会被拒） */
    delete: (args: { id: string }) => Promise<{ ok: boolean; reason?: 'builtin' | 'active' | 'not-found' }>
    /** 当前插槽注册明细（诊断 / 可观测性） */
    slots: () => Promise<Record<SlotKind, SlotEntry[]>>
    /* ---- v0.33.0：配置能力 ---- */
    /** 从磁盘上的 `*.json` 导入（只接受绝对路径，main 侧校验存在性 + 扩展名） */
    importFile: (args: { path: string; activate?: boolean }) => Promise<{ ok: boolean; report?: ActivationReport; issues: ValidationReport['issues'] }>
    /** 增量更新一个已有工作台（内置台会被拒 → 需先克隆） */
    update: (args: { id: string; patch: Record<string, unknown> }) => Promise<{ ok: boolean; report?: ActivationReport; issues: ValidationReport['issues']; reason?: 'builtin' | 'not-found' | 'invalid' }>
    /** 克隆（内置台 → 用户台是主路径；新 id 冲突会被拒） */
    clone: (args: { fromId: string; newId: string; newName?: string }) => Promise<{ ok: boolean; profile?: WorkbenchProfile; issues: ValidationReport['issues']; reason?: 'not-found' | 'id-exists' | 'invalid' }>
    /** 导出为 JSON（不给 targetPath 时只返回字面量，由 renderer 决定落盘与否） */
    export: (args: { id: string; targetPath?: string }) => Promise<{ ok: boolean; path?: string; json: string; reason?: 'not-found' | 'invalid-path' | 'write-failed' }>
    /**
     * 弹出原生文件选择器（只在 main 侧可用；返回 null 表示用户取消）。
     *
     * 顺带回传**已解析的 JSON**，让 renderer 能走真正的干跑（`profile:validate`）
     * 而不必自己读盘 —— renderer 始终不接触任意文件路径。
     * `error` 非空表示读盘/解析失败（此时 `raw` 为 undefined）。
     */
    pickFile: () => Promise<{ path: string | null; raw?: unknown; error?: string }>
    /** 订阅工作台切换事件（任一窗口切换后广播） */
    onChanged: (cb: (payload: { profileId: string; ok: boolean }) => void) => () => void
  }
  /**
   * v0.33.0：插件注册表（插件插拔能力）。
   *
   * 纪律：启停/卸载**必须即时生效** —— main 侧重建 `plugin` 来源插槽后广播
   * `plugin:changed`，renderer 免重启刷新。内置示例插件**可禁用不可卸载**。
   */
  /** v0.34.1：面板取数（宿主主进程发起，规避渲染层 CORS） */
  panel: {
    /**
     * 取一份网络数据给面板用。只支持 http/https；响应体上限 2MB；超时由宿主夹取。
     * 失败**返回原因**而不是抛错 —— 面板要把它显示成人话。
     */
    fetch: (req: {
      url: string
      method?: 'GET' | 'POST'
      headers?: Record<string, string>
      response?: 'json' | 'text'
      timeoutMs?: number
    }) => Promise<{
      ok: boolean
      status?: number
      json?: unknown
      text?: string
      error?: string
    }>
  },
  plugin: {
    /** 全部插件（随包 ∪ 全局 ∪ 本工作区），含启停态与校验问题 */
    list: (args?: { scope?: 'workspace' | 'global' | 'all' }) => Promise<PluginSummary[]>
    /** 启停（内置插件允许禁用；禁用后其插槽条目立即消失）。scope 决定写哪一级偏好 */
    setEnabled: (args: { id: string; enabled: boolean; scope?: 'workspace' | 'global' }) => Promise<{
      ok: boolean
      reason?: string
    }>
    /** 卸载用户插件（内置插件会被拒）；v0.36.0 起 purgeData 可连私有 KV 一起清 */
    uninstall: (args: { id: string; purgeData?: boolean }) => Promise<{ ok: boolean; reason?: string }>
    /** 重新扫描插件目录（文件系统外部改动后手动刷新） */
    rescan: () => Promise<PluginSummary[]>
    /** 在系统文件管理器中打开插件目录（给用户放插件用） */
    openDir: (args?: { scope?: 'workspace' | 'global' }) => Promise<{ ok: boolean; path: string }>
    /** 导出一个内置示例插件到用户目录（脚手架，P1） */
    exportSample: (args: { id: string }) => Promise<{ ok: boolean; path?: string; reason?: string }>
    /** 订阅插件集合变化（启停/卸载/重扫后广播） */
    onChanged: (cb: (payload: { pluginId: string }) => void) => () => void

    /* ---------- ★ v0.35.0：代码插件 ---------- */
    /** 运行期诊断 + 覆盖关系 + 已开会话数 */
    runtimeStatus: (args?: { id?: string }) => Promise<PluginRuntimeReport>
    /** 启用插件贡献的代码视图（渲染层建 Tab 用） */
    views: () => Promise<PluginViewSummary[]>
    /** 打开视图（会按需先激活 Host 半） */
    viewOpen: (args: { pluginId: string; viewRef: string }) => Promise<PluginViewOpenResult>
    /** 关闭视图会话（幂等） */
    viewClose: (args: { sessionId: string }) => Promise<{ ok: boolean }>
    /** Client 半的桥调用（白名单方法；session 不匹配即安全丢弃） */
    viewCall: (args: PluginViewCallRequest) => Promise<PluginViewCallResult>
    /** Client 半的事件上行（无应答，最常用于 `ui.ready`） */
    viewEvent: (args: { sessionId: string; event: string; params?: unknown }) => void
    /** 新建插件脚手架（生成最小可运行目录） */
    scaffold: (args: { id: string; name: string; kind: string; scope: 'workspace' | 'global' }) => Promise<{
      ok: boolean
      dir?: string
      reason?: string
    }>
    /** 迁移对账（返回清掉的死条目与映射的旧值） */
    migrateCheck: () => Promise<{ cleaned: string[]; migrated: string[] }>
    /** 订阅某插件的运行期状态变化 */
    onRuntimeChanged: (cb: (status: PluginRuntimeStatus) => void) => () => void
    /** 订阅「给某视图会话推事件」 */
    onViewPost: (cb: (payload: { sessionId: string; payload: unknown }) => void) => () => void
    /** 订阅「请打开某视图」（模型侧控制工具触发） */
    onViewOpenRequest: (cb: (payload: { pluginId: string; viewRef: string }) => void) => () => void

    /* ---------- ★ v0.36.0：安装 / 命令 ---------- */
    /** 安装插件包（zip）。不传 zipPath 时 main 弹文件选择框；两段式：首次回 needsConfirm 预览，确认后带 confirmed 重调 */
    installZip: (args?: { zipPath?: string; confirmed?: boolean; overwrite?: boolean }) => Promise<PluginInstallZipResult>
    /** 列出启用插件贡献的命令（QuickAction 与插件详情共用） */
    listCommands: (args?: { pluginId?: string }) => Promise<PluginCommandEntry[]>
    /** 触发一条插件命令（未激活会先懒激活；失败如实报错） */
    runCommand: (args: { pluginId: string; commandId: string }) => Promise<{ ok: boolean; message?: string }>
  }
  /** v0.4.0：主题（同步原生界面 + 监听系统主题变化） */
  theme: {
    /** 应用主题到原生界面（文件选择器/对话框/上下文菜单） */
    apply: (theme: ThemeMode) => Promise<void>
    /** 获取系统当前主题（'system' 模式下用于解析实际效果） */
    getSystemTheme: () => Promise<ResolvedTheme>
    /** 订阅系统主题变化（用户在 OS 设置中切换浅深时触发） */
    onSystemChange: (cb: (systemTheme: ResolvedTheme) => void) => () => void
  }
  /** v0.3.0：跨平台窗口控制 + 平台标识 */
  platform: NodeJS.Platform
  window: {
    minimize: () => Promise<void>
    toggleMaximize: () => Promise<boolean>
    close: () => Promise<void>
    isMaximized: () => Promise<boolean>
  }
  /** v0.8.1：工具执行确认（Main → Renderer 请求，Renderer 回传结果） */
  confirm: {
    /** 订阅工具确认请求（shell 等需要用户确认的操作） */
    onRequest: (cb: (req: ToolConfirmRequest) => void) => () => void
    /**
     * 回传确认结果（session=true 表示本次会话内不再询问同一条命令）
     * v0.14.0 Task 6：reason 区分「显式拒绝 / 关闭对话框」，避免误报「用户拒绝」。
     */
    respond: (requestId: string, allowed: boolean, session?: boolean, reason?: ConfirmRespondReason) => Promise<void>
  }
  /** v0.14.0 Task 2：chat/task 分流判定（Composer 发送前调用） */
  route: {
    classify: (input: string, ctx?: RouteClassifyRequest['ctx']) => Promise<RouteClassifyDecision>
  }
  /** v0.15.x：上下文真实用量按需估算（非运行态也能展示 system + messages + tools + memoryInjection） */
  context: {
    estimate: (taskId: string) => Promise<ContextEstimateResult | null>
    /** Task 6：获取上下文占比明细（7 分类 + 可下钻 detail） */
    getBreakdown: (taskId: string) => Promise<ContextBreakdownResult | null>
    /** Task 6：移除指定分类的指定项（如移除某个文件 / 关闭某技能） */
    removeItem: (taskId: string, category: ContextCategory, detailId: string) => Promise<boolean>
    /** Task 6：清空某类上下文（如清空所有文件引用） */
    clearCategory: (taskId: string, category: ContextCategory) => Promise<boolean>
  }
  /**
   * v0.30.0：TaskGraph 任务面板 IPC（13 个频道）
   *
   * 统一响应包络 `GraphResult<T>`：`{ ok: true, data }` 或 `{ ok: false, error }`。
   * 失败时 `error` 是**结构化错误**（含 `invariant` / `hint`），UI 直接渲染 `hint`，
   * 不需要自己拼文案 —— 保证"引擎给模型的纠错提示"与"给人看的提示"同源
   * （设计稿 §S4：拒绝要有结构化理由，而非"操作失败"）。
   */
  graph: {
    /** 读取完整图（含 evidence 明细、notes、修订）。无图返回 null。 */
    get: (taskId: string) => Promise<GraphResult<TaskGraph | null>>
    /** 面板专用轻量投影（树 + 计数 + 预算 + 通知条），一次拉齐画面所需信息 */
    snapshot: (taskId: string) => Promise<GraphResult<GraphSnapshot | null>>
    /** 用户编辑节点字段（标题 / 意图 / 优先级 / notes） */
    updateNode: (payload: GraphNodeUpdatePayload) => Promise<GraphResult<GraphSnapshot>>
    /** 用户追加子任务（derivedFrom: manual） */
    createNode: (payload: GraphNodeCreatePayload) => Promise<GraphResult<GraphSnapshot>>
    /** 图内删除节点（连带子树）。reason 必填。 */
    deleteNode: (payload: GraphNodeDeletePayload) => Promise<GraphResult<GraphSnapshot>>
    /** 手工改状态。绕过不变量需 force + reason（二次确认 + 记 Revision）。 */
    setStatus: (payload: GraphSetStatusPayload) => Promise<GraphResult<GraphSnapshot>>
    /** 回答 needs_human（submit / skip / cancel-all） */
    answerBlock: (payload: GraphAnswerPayload) => Promise<GraphResult<GraphSnapshot>>
    /** 决定 Replan 补丁（accept / reject / edit） */
    decideReplan: (payload: GraphReplanDecisionPayload) => Promise<GraphResult<GraphSnapshot>>
    /** 处理收敛报告（accept-all / accept-some / dismiss） */
    resolveConverge: (payload: GraphConvergePayload) => Promise<GraphResult<GraphSnapshot>>
    /** 用户覆盖 Tier（记入 revisions 作为 few-shot） */
    setTier: (payload: { taskId: string; tier: Tier }) => Promise<GraphResult<GraphSnapshot>>
    /** 导出 graph.md（只读渲染产物） */
    exportMd: (taskId: string) => Promise<GraphResult<{ path: string }>>
    /** 从快照恢复（图损坏时的唯一出口） */
    restoreSnapshot: (payload: { taskId: string; stamp: string }) => Promise<GraphResult<GraphSnapshot>>
    /** 用户主动触发一次收敛检查（深度：含漂移与重复实现检测） */
    runConverge: (taskId: string) => Promise<GraphResult<GraphSnapshot>>
    /** 待批准的 Replan 补丁列表（面板刷新时补齐通知条） */
    pendingPatches: (taskId: string) => Promise<ReplanPatch[]>
    /** P8：读取计划闸门瞬时态（首帧；后续增量走 `onUpdate` kind='plan'）。无闸门返回 null */
    pendingPlan: (taskId: string) => Promise<PlanApproval | null>
    /** P8：决定计划闸门（approve 冻结 AC 并放行 / reject 打回 / edit 反向解析校验后合并） */
    decidePlan: (payload: GraphPlanDecisionPayload) => Promise<GraphResult<GraphSnapshot | null>>
    /** v0.38.1（D173）：关闭降级错误卡（仅 degraded 闸门可关；幂等，已不存在返回 ok） */
    dismissPlanDegraded: (taskId: string) => Promise<GraphResult<null>>
    /** 指标快照（幻影完成率 / 同步开销率，用于开发期观测） */
    metrics: () => Promise<MetricsSnapshot>
    /** v0.30.1 F3-1：无图时返回默认策略块（面板降级展示，纯新增频道） */
    defaultPolicy: () => Promise<PolicyBlock>
    /** 增量刷新推送（graph_patch / status / evidence / needs_human / replan / converge / notice / plan 全走这条） */
    onUpdate: (cb: (payload: GraphUpdatePayload) => void) => () => void
  }
}

/* ============================================================
 * v0.30.0：TaskGraph IPC 载荷类型
 * ============================================================ */

/** 面板增量刷新载荷（`graph:update` 通道） */
export interface GraphUpdatePayload {
  taskId: string
  graphId: string
  kind: 'patch' | 'status' | 'evidence' | 'needs-human' | 'replan' | 'converge' | 'notice' | 'created' | 'plan'
  /** kind='patch' 时的增量行变更（沿用 v0.18 的 patch 策略，不整图广播） */
  changes?: NodeChange[]
  graphRevision?: number
  /** 需要面板立刻重新拉快照（大变更：replan / converge 应用后、图创建后） */
  refresh?: boolean
  /**
   * v0.32.1（缺陷 D36）：kind='status' 时携带的**图级** status。
   *
   * 为什么需要它：`persist()` 只在有节点变更时才广播 `graph:update`，而「回合收口 /
   * 新一轮重开」改的是图级 status、节点零变更 —— 不带这个字段的话面板收不到刷新信号，
   * 任务 `done` 后面板仍显示「进行中」。
   */
  graphStatus?: NodeStatus
  reason?: string
}

export interface GraphNodeUpdatePayload {
  taskId: string
  nodeId: string
  patch: Partial<Pick<TaskNode, 'title' | 'intent' | 'description' | 'priority' | 'notes'>>
}

export interface GraphNodeCreatePayload {
  taskId: string
  parentId: string | null
  title: string
  intent?: string
  layer?: NodeLayer
  /** 插到该节点之后（同一父下） */
  after?: string
}

export interface GraphNodeDeletePayload {
  taskId: string
  nodeId: string
  /** 必填：图内删除不等于取消，需要留痕说明为什么 */
  reason: string
}

export interface GraphSetStatusPayload {
  taskId: string
  nodeId: string
  status: NodeStatus
  reason?: string
  /** 二次确认后绕过不变量（记入 revisions，reason 必填） */
  force?: boolean
}

export interface GraphAnswerPayload {
  taskId: string
  nodeId: string
  action: 'submit' | 'skip' | 'cancel-all'
  /** submit 时的答案（选项 label 或自定义文本） */
  answer?: string
  /** 补充说明，追加进 node.notes */
  note?: string
}

export interface GraphReplanDecisionPayload {
  taskId: string
  patchId: string
  decision: 'accept' | 'reject' | 'edit'
  /** reject / edit 时的用户说明 */
  userNote?: string
}

export interface GraphConvergePayload {
  taskId: string
  action: 'accept-all' | 'accept-some' | 'dismiss'
  /** accept-some 时选中的 unmodeledWork 下标 */
  indices?: number[]
}

/**
 * P8 · 计划闸门决策载荷。
 *
 * - `approve`：`spec.state` 置 `approved` + AC 快照为 `frozenTests`（I3 生效）→ 放行执行；
 *   F6.2 增强：`approvedItemIds` 勾选子集（缺省 = 全选；未勾选项按 `cancelled` 收口）、
 *   `nodeEdits` 行内改题（合并进图并记 Revision）、`startExecution:false` = 仅保留计划不执行；
 * - `reject` ：记 `Revision.reason='user-rejected'`，`userNote` 作为用户消息注入，Planner 重规划；
 * - `edit`   ：`markdown` 走反向解析 + schema 校验，通过则合并进 spec（仍待批准），
 *              失败返回 `SCHEMA_INVALID` + `violatedBy.field`（前端高亮该字段并保留原 JSON）。
 */
export interface GraphPlanDecisionPayload {
  taskId: string
  decision: 'approve' | 'reject' | 'edit'
  /** reject 时的打回说明（必填，会作为用户消息注入对话流） */
  userNote?: string
  /** edit 时改写后的 Markdown（只读渲染产物 graph.md 的内容） */
  markdown?: string
  /** F6.2：approve 时勾选的结构行节点 id；缺省 = 全部；空数组 = 拒绝（SCHEMA_INVALID） */
  approvedItemIds?: string[]
  /** F6.2：approve 时用户行内改过的计划项标题（合并进图并记 Revision） */
  nodeEdits?: { id: string; title: string }[]
  /** F6.2：approve 后是否随即放行执行；`false` = 仅保留计划不执行（不注入续跑消息） */
  startExecution?: boolean
}

/**
 * v0.30.0：把 TaskGraph 的契约类型透出给 preload / main / renderer 三方共用。
 * 透出而不是重复定义 —— 保证「一份类型，三处引用」，不会出现面板与内核字段漂移。
 */
export type {
  GraphResult,
  GraphSnapshot,
  GraphRow,
  GraphNotice,
  PlanApproval,
  AcceptanceStatus,
  EvidenceKind,
  ReplanOp,
  MetricsSnapshot,
  NodeStatus,
  NodeLayer,
  NodeChange,
  Tier,
  TaskGraph,
  TaskNode,
  ReplanPatch,
  ReplanApprovalLevel,
  DriftReport,
  GraphWriteError,
} from './graph'

/* ============================================================
 * v0.30.0 end
 * ============================================================ */

declare global {
  interface Window {
    ark: ArkApi
  }
}
