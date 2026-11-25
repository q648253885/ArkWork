/* ============================================================
 * ArkWork — Renderer Store 类型层（v0.27.0 R3：自 store.ts 纯移动）
 * 视图类型 + AppState 单一接口；各 slice 以 Pick<AppState, …> 认领字段，
 * 组合处（index.ts）由 TS 结构化校验字段覆盖完整性。
 * ============================================================ */
import type {
  Agent,
  Skill,
  McpServer,
  LlmModel,
  DockTabId,
  DockPreset,
} from '@shared/types/agent'
import type { Task } from '@shared/types/task'
// v0.32.0：Workbench Profile（插件模式）
import type {
  ActivationReport,
  CompositionSnapshot,
  Degradation,
  ProfileSummary,
} from '@shared/types/profile'
import type { ReActStep, ReActEvent } from '@shared/types/react'
// v0.36.0（F4.1）：并行子 agent 组卡视图与进度事件载荷
import type { SubagentProgressPayload } from '@shared/types/react'
// v0.38.0（A4/A5/A9）：交互区投影事件（turn_note / gate_blocked）
import type { SessionEvent } from '@shared/types/conversation'
import type { SubagentChildView } from '@shared/types/flow'
import type {
  TaskProgress,
  TaskProgressMilestone,
  TaskProgressStepStatus,
} from '@shared/types/progress'
import type { MemoryItem } from '@shared/types/memory'
import type {
  FsNode,
  LogEntry,
  TestModelRequest,
  TestModelResult,
  ThemeMode,
  ResolvedTheme,
  AgentAddInput,
  SkillAddInput,
  SkillUpdatePatch,
  McpAddInput,
  MarketSearchResult,
  SkillMetadata,
  MarketplaceSource,
  ToolConfirmRequest,
  ToolProgressEvent,
  TaskTextDeltaPayload,
  TextDeltaKind,
  ConfirmRespondReason,
  Locale,
} from '@shared/types/ipc'
import type { PermissionMode, ResolvedRules, PermissionRuleEntry, PermissionRuleBehavior } from '@shared/types/permission'
// v0.31.0 B2：编辑器文件能力的类型真源
import type { ConflictInfo, EditorDocMeta, TextEncoding } from '@shared/types/fs'
// v0.31.0 B3：交互区展示模型（层级骨架）
import type { FlowViewMode } from '@shared/types/flow'
import type { SaveOutcome } from '../services/editorDoc'
// v0.33.0：面板 Tab（来自 shared 纯函数层，保证与 main 侧同一套归一规则）
import type { PanelTab } from '@shared/utils/panel-model'
import type { SlotEntry, SlotKind } from '@shared/types/profile'
import type { PluginRuntimeStatus, PluginSource, PluginSummary } from '@shared/types/plugin'
import type { PluginInstallZipResult } from '@shared/types/ipc'
import type { ThemeTokens } from '@shared/utils/theme-tokens'
import type { RendererKindName } from '@shared/types/vlib'
import type {
  ConversationItem,
  Automation,
  KnowledgeBase,
  PlanItemState,
  Suggestion,
} from '@shared/types/conversation'

export type Activity = 'tasks' | 'files' | 'memory' | 'skills' | 'automations' | 'kb'
/** v0.3.0 旧：右栏 Tab（保留兼容，实际不再使用） */
export type LeftView = 'tasks' | 'automations' | 'market' | 'agents' | 'kb' | 'settings'
export type RightTab = 'preview' | 'files' | 'memory'
export type PickerKind = 'agent' | 'skill' | 'mcp' | 'model'

/* ============================================================
 * v0.9.0 — 工作台重排：LeftNav（全局） × RightDock（任务上下文）
 * ============================================================ */

/** v0.9.0 F900：全局模块页（CenterStage 整页切换的模块管理页） */
/** redesign-workspace-navigation Task 3 + Task 4 接入：
 *  - 'settings'：作为 Center Stage 页面化的设置入口（替代旧 Modal），
 *    当前 Task 3 由 Sidebar 单击直达触发；Task 4 将在 ModulePage.tsx 中
 *    接入 Settings 五分区内容渲染。当前 ModuleBody 对 'settings' 返回
 *    占位引导，与 Task 4 工作面不冲突。 */
/** v0.33.0：新增 'workbench' —— 工作台中心（工作台 / 插件 / 诊断三子页）。
 * 它是配置能力的宿主页，由 `components/workbench/WorkbenchCenter.tsx` 渲染。 */
export type ModulePage = 'automations' | 'skills' | 'agents' | 'kb' | 'memory' | 'settings' | 'workbench'

/** v0.11.0 F1102：设置弹窗 Tab（模型 / 工作区 / 知识库 / 外观 / 快捷键 / 高级）
 * Task 8：新增 'knowledge' Tab — 全局知识库开关（SettingsContent KnowledgeSection）。 */
// polish3 §Task 2.4：删除 shortcuts 成员（HelpCenter 内 ⌘? 唯一总表入口）
export type SettingsTab = 'models' | 'workspace' | 'knowledge' | 'appearance' | 'advanced'

/** fix-workspace-task-automation-memory Task 5 — Inspector 五固定 Tab。
 * 顺序固定为：清单 / 上下文 / 文件 / 日志 / 浏览器。独立的「工具」Tab 已并入上下文面板。
 * 默认 Tab 为「清单」(todos) —— 最普适且与对话内 Plan 卡同源。
 * v0.27.0 r10-F14a：补「终端」——TerminalPanel 原宿主 RightDock 自 v0.17 起无挂载点，
 * 组件成孤儿；纳入 Inspector 第 6 Tab 使 F14 输出查看器定位对用户可达。
 */
export type InspectorTabId = 'todos' | 'context' | 'files' | 'logs' | 'browser' | 'terminal'

/**
 * v0.33.0：Inspector Tab 的**运行时引用**。
 *
 * 内置六项用 `InspectorTabId`；插件/工作台声明贡献的面板用 `panel:<name>`。
 * ★ v0.35.0：插件**代码视图**用 `view:<name>`（`PluginViewHost` 渲染）。
 *   两者刻意分开命名空间 —— 渲染路径与安全模型完全不同（白名单组件 vs 任意插件 HTML），
 *   同名会让「视图」在日志与诊断里与「面板」混为一谈。
 *
 * 类型上是宽联合（模板字面量），值级校验由 `shared/utils/panel-model.ts` 的
 * `isPanelTabRef` / `panelRefToInspectorTab` / `isPluginViewRef` 负责 ——
 * manifest 与视图列表来自磁盘/跨进程，不能只靠类型把守。
 */
export type InspectorTabRef = InspectorTabId | `panel:${string}` | `view:${string}`

export interface DockPrefs {
  tabs: DockTabId[]
  defaultTab: DockTabId
  /** 用户手动增删/排序/隐藏过 Tab 后置位——该智能体预设不再覆盖用户偏好 */
  customized: boolean
}
export type ModelHealth = 'unconfigured' | 'ok' | 'missing' | 'disabled'
/** v0.31.0 B2：新增 'editor' —— 语义是「这个 Tab 当前处于编辑态」（§3.5） */
/**
 * v0.33.0：`RendererKind` 改为**派生**自 shared 的 `RENDERER_KIND_WHITELIST`
 * （唯一真源）—— 插件清单校验（VP4）与 profile 校验（V2）都在纯函数层按值
 * 判定合法性，纯函数层不能 import renderer 类型，因此白名单必须放在 shared。
 * 这里保留原名导出，消费者零改动。
 */
export type RendererKind = RendererKindName
export type { RendererKindName }

export interface PreviewTab {
  id: string
  /**
   * v0.34.1：浮窗承载**插件面板**（此前浮窗只认 file / url）。
   * `params` 参与面板 URL 的 `{{key}}` 替换 —— 行点击打开个股详情靠它。
   */
  target:
    | { kind: 'file'; path: string }
    | { kind: 'url'; url: string }
    | { kind: 'panel'; panelRef: string; title: string; params?: Record<string, unknown> }
  renderer: RendererKind
  mode: 'preview' | 'pinned'
  viewMode?: string
  scrollTop?: number
}

export interface PreviewWindowState {
  id: string
  bounds: { x: number; y: number; w: number; h: number }
  pinned: boolean
  tabs: PreviewTab[]
  activeTabId: string
}

export interface MinimizedCapsule {
  id: string
  title: string
  icon: string
  tabCount: number
  /** v0.31.0 C3：整窗快照 —— 最小化时留存 tabs/bounds/pinned，恢复时按此重建（修复「恢复成空窗」） */
  snapshot: PreviewWindowState
}

/* ============================================================
 * v0.31.0 B3 — 交互区 UI 状态（正本 interaction 07 §2.2 照引）
 * ============================================================ */

/** 单块 UI 状态（展开态需在虚拟化后存活，见 06 §6.2 L13） */
export interface BlockUiState {
  open: boolean
  /** 用户是否手动干预过（04 §5.2 G6 ①；沿用 v0.30.2 的三态语义） */
  userOpen: boolean | null
  /** 4.2 §5.2 G6 ③：最短展示保护用的首次可见时刻 */
  firstVisibleAt?: number
}

export interface TurnUiState { collapsed: boolean }

/** RootState 的 flow 子状态（uiSlice 认领） */
export interface FlowUiState {
  /** 视图模式（03 §六），默认 'standard' */
  viewMode: FlowViewMode
  /** 全局显示思考开关（03 §6.1），默认 true */
  showThinking: boolean
  blockUiState: Record<string, BlockUiState>
  turnUiState: Record<string, TurnUiState>
  /** 滚动锚点（06 §5.2 L10） */
  scrollAnchorByTask: Record<string, { blockId: string; offset: number }>
}

/** 工作区类型 — 关联一个真实文件夹目录 */
export interface Workspace {
  id: string
  name: string
  /** 关联的文件夹绝对路径；default 工作区为空（使用内置目录） */
  path: string
  createdAt: number
}
export type ToastLevel = 'critical' | 'info' | 'silent'

export interface Toast {
  id: string
  type: 'success' | 'warning' | 'danger'
  /** Phase A Task 4：分级 — silent 不渲染 UI；critical 强制展示；info 默认行为 */
  level: ToastLevel
  message: string
  action?: { label: string; onClick: () => void }
  /** 自动消失时长（ms）；0 = 不自动消失（danger 默认） */
  duration: number
}

/** 上下文变更 chip（B4）— 对话流内可见的上下文操作痕迹 */
export interface CtxChip {
  id: string
  text: string
  ts: number
  variant: 'update' | 'compress'
}

/** ConfirmDialog 选项（B6） */
export interface ConfirmDialogOpts {
  title: string
  body: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  /** v0.28.0：默认焦点落在取消键上（高危二次确认防回车误启，如 bypassPermissions） */
  focusCancel?: boolean
}

/** ConfirmDialog 内部状态（含回调） */
export interface ConfirmDialogState extends Required<ConfirmDialogOpts> {
  open: boolean
  onConfirm: () => void
}
export interface AppState {
  // v0.32.0：Workbench Profile（插件模式）—— 完整类型见 slices/profileSlice.ts 的 ProfileState
  // v0.7.0 布局：Activity Bar + SidePanel
  sidePanelWidth: number
  sidePanelCollapsed: boolean
  activeActivity: Activity
  setSidePanelWidth: (w: number) => void
  toggleSidePanel: () => void
  setActiveActivity: (a: Activity) => void
  /** 兼容旧代码：toggleLeft → toggleSidePanel */
  toggleLeft: () => void
  leftCollapsed: boolean
  leftWidth: number
  setLeftWidth: (w: number) => void
  /** v0.7.0：兼容旧代码的 rightCollapsed（始终 true，右栏已下线） */
  rightCollapsed: boolean
  rightWidth: number
  setRightWidth: (w: number) => void
  toggleRight: () => void
  openRight: (tab?: RightTab) => void
  closeRight: () => void

  // ============================================================
  // v0.9.0 F900 — LeftNav（全局导航）
  // ============================================================
  /** LeftNav 展开（240px） / 折叠（64px 图标栏） */
  leftNavCollapsed: boolean
  toggleLeftNav: () => void
  setLeftNavCollapsed: (b: boolean) => void

  // ============================================================
  // v0.9.0 F901 — RightDock（任务上下文 Dock）
  // ============================================================
  rightDockCollapsed: boolean
  rightDockWidth: number
  activeDockTab: DockTabId
  toggleRightDock: () => void
  setRightDockWidth: (w: number) => void
  setActiveDockTab: (t: DockTabId) => void
  /** 打开 Dock 并切到指定 Tab（Tab 不存在时忽略） */
  openDockTab: (t: DockTabId) => void
  /** 当前智能体的有效 Dock 布局（预设 × 用户偏好合并结果） */
  dockTabs: DockTabId[]
  dockDefaultTab: DockTabId
  /** 用户偏好（按 工作区 × 智能体 记忆，ui-state 持久化） */
  dockPrefs: Record<string, DockPrefs>
  setDockPrefs: (agentId: string, prefs: DockPrefs) => void
  resetDockPrefs: (agentId: string) => void
  /** 工作台布局提示条内容（智能体切换后一次性轻提示） */
  dockNotice: string | null
  setDockNotice: (msg: string | null) => void

  // ============================================================
  // fix-workspace-task-automation-memory Task 5 — Inspector（五固定 Tab，默认 Todos）
  // ============================================================
  /**
   * Inspector 当前选中 Tab。
   * v0.33.0 起类型放宽为 `InspectorTabRef` —— 面板 Tab（`panel:<name>`）与
   * 内置六项共用同一字段；面板消失（插件被禁用）时由 `uiSlice` 回落内置默认。
   */
  inspectorTab: InspectorTabRef
  setInspectorTab: (t: InspectorTabRef) => void
  /** v0.17.0 F13：可见 Tab 顺序（用户可拖动重排，持久化） */
  inspectorTabOrder: InspectorTabId[]
  /** v0.17.0 F13：被拖出隐藏的 Tab（收纳于工具栏底部「已隐藏」区） */
  hiddenInspectorTabs: InspectorTabId[]
  setInspectorTabOrder: (order: InspectorTabId[]) => void
  hideInspectorTab: (tab: InspectorTabId) => void
  restoreInspectorTab: (tab: InspectorTabId) => void

  // ============================================================
  // v0.9.0 F900 — 全局模块页（CenterStage 整页切换）
  // ============================================================
  modulePage: ModulePage | null
  openModulePage: (page: ModulePage) => void
  closeModulePage: () => void
  /** 模块页关闭后 RightDock 恢复到展开态（doc 01 §3.2：回任务时恢复） */
  prevRightDockOpen: boolean

  // v0.7.0 F710：PreviewWindow 浮窗
  previewWindow: PreviewWindowState | null
  minimizedPreviews: MinimizedCapsule[]
  openPreview: (
    path: string,
    opts?: { pinned?: boolean; rendererOverride?: RendererKind },
  ) => Promise<void>
  openPreviewUrl: (url: string) => void
  /**
   * v0.34.1：把插件面板打开到浮窗（可一次多个 → 多个 Tab）。
   * 面板 ref 必须能在当前面板 Tab 全集里解析到，否则浮窗显示「面板不可用」。
   */
  openPanelPreview: (
    panelRefs: string[],
    params?: Record<string, unknown>,
  ) => void
  closePreview: () => void
  togglePreviewPin: () => void
  minimizePreview: () => void
  restoreMinimized: (id: string) => void
  /** v0.31.0 C3：丢弃指定最小化窗（胶囊 ✕ = 仅移除，不恢复、不动现窗） */
  discardMinimized: (id: string) => void
  closePreviewTab: (tabId: string) => void
  setActivePreviewTab: (tabId: string) => void
  updatePreviewBounds: (bounds: PreviewWindowState['bounds']) => void

  // v0.7.0 F714：⌘P 快速打开
  quickOpenOpen: boolean
  setQuickOpenOpen: (b: boolean) => void

  // Task 14：HelpCenter 全局浮层（⌘? / ⌘/ 触发）
  helpOpen: boolean
  setHelpOpen: (b: boolean) => void
  toggleHelp: () => void

  // ---- 导航 ----
  leftView: LeftView
  setLeftView: (v: LeftView) => void
  rightTab: RightTab
  setRightTab: (t: RightTab) => void

  // ---- 数据加载状态 ----
  loading: boolean
  error: string | null

  // ---- v0.5.0 反馈系统（Toast / ConfirmDialog / CtxChip）----
  toasts: Toast[]
  pushToast: (t: Omit<Toast, 'id' | 'level'> & { level?: ToastLevel }) => string
  dismissToast: (id: string) => void
  confirmDialog: ConfirmDialogState
  confirm: (opts: ConfirmDialogOpts) => Promise<boolean>
  // v0.8.1：工具执行确认请求（Main → Renderer 浮层）
  pendingConfirm: ToolConfirmRequest | null
  respondConfirm: (requestId: string, allowed: boolean, session?: boolean, reason?: ConfirmRespondReason) => void
  ctxChips: CtxChip[]
  pushCtxChip: (chip: Omit<CtxChip, 'id' | 'ts'>) => void

  // ---- 任务 ----
  tasks: Task[]
  selectedTaskId: string | null
  selectedTask: Task | null
  // ---- v0.18.0：planItem Optimistic overlay ----
  /**
   * 用户手动切状态后尚未 ack 的状态覆盖。
   *  - key 1：taskId；key 2：planItemId
   *  - value：{ targetStatus, submittedTs, clientVersion? }
   * 渲染优先级：optimisticOverlay > task.planItems[i].status > 'pending'
   */
  optimisticOverlay: Record<string, Record<string, { targetStatus: import('@shared/types/task').PlanItemStatus; submittedTs: number; clientVersion?: number }>>
  /** v0.18.0：每 task 的 planListVersion（Main 端 patch/snapshot 同步推进） */
  planListVersion: Record<string, number>
  /**
   * v0.37.0：任务清单账本快照（**唯一真相源的只读投影**）。
   * 携带任务模式（模型自选，UI 只读）、恢复点提示、未收口计数。
   * 由 `task:ledger-changed` 单向推送 + `fetchLedgerSnapshot` 主动拉取。
   */
  ledgerSnapshots: Record<string, import('@shared/types/ipc').LedgerSnapshotView>
  /** v0.37.0：写入/覆盖某任务的账本快照 */
  setLedgerSnapshot: (taskId: string, snapshot: import('@shared/types/ipc').LedgerSnapshotView | null) => void
  /** v0.18.0：用户在 TodoPanel 触发的动作（行级 inFlight 角标显示） */
  planItemInFlight: Record<string, Record<string, 'submitted' | 'rejected'>>
  /** v0.18.0：写入 Optimistic + 立即本地生效；返回 clientVersion 预测值（后续 reconcile 用） */
  markPlanItemOptimistic: (taskId: string, planItemId: string, targetStatus: import('@shared/types/task').PlanItemStatus) => number
  /** v0.18.0：Main 端 patch 回执 ack（删除 optimistic，角标消失） */
  commitPlanItemOptimistic: (taskId: string, planItemId: string) => void
  /** v0.18.0：Main 端拒绝回执（回滚 + 弹 Toast） */
  rejectPlanItemOptimistic: (taskId: string, planItemId: string, reason: string) => void
  /** v0.15.x：ask_user 暂停态展示的 Agent 问题全文（非 ask_user 暂停时为 null） */
  askUserQuestion: string | null
  /**
   * Task 4：建议优先的任务交互 — 当前对话末尾的建议卡片数据。
   * 来源：ask_user 事件附带的 suggestions / task_complete 后自动生成的下一步建议。
   * 用户点击建议 → 填入 Composer 输入框（通过 composer:fill 事件）；也可继续自由输入。
   */
  suggestions: Suggestion[]
  /** 设置建议列表（覆盖式） */
  setSuggestions: (suggestions: Suggestion[]) => void
  /** 清空建议列表 */
  clearSuggestions: () => void
  /** v0.27.1：ask_user 门禁双清（问题全文 + 建议卡片一次性清空） */
  clearAskUser: () => void
  selectTask: (id: string) => Promise<void>
  refreshTasks: () => Promise<void>
  createTask: (input: { title: string; text: string }) => Promise<Task | null>
  /** 在当前任务中追加用户消息并运行（续聊） */
  sendMessage: (text: string) => Promise<void>
  runTask: (id: string) => Promise<void>
  pauseTask: (id: string) => Promise<void>
  cancelTask: (id: string) => Promise<void>
  /** v0.5.0（B1）：恢复已暂停的任务 */
  resumeTask: (id: string) => Promise<void>
  /** v0.5.0（B3）：从指定 iteration 重新生成（v0.5.0 退化为整轮重跑） */
  regenerateMessage: (taskId: string, iteration: number) => Promise<void>
  /** v0.5.0（B3）：导出当前任务对话为 Markdown 文件（提取自 Composer） */
  exportConversation: () => void
  /** v0.34.1：把当前任务对话以与导出相同的 Markdown 复制到剪贴板 */
  copyConversation: () => Promise<void>
  /** v0.3.1：删除任务（后端 deleteTask 已存在，补前端接入） */
  deleteTask: (id: string) => Promise<void>
  /** v0.3.1：切换收藏（后端 setTaskStarred 已存在） */
  toggleStar: (id: string) => Promise<void>
  /** v0.3.1：重命名任务（复用 updateTask） */
  renameTask: (id: string, title: string) => Promise<void>
  /** v0.8.0 F813：设置任务级知识库启用集合 */
  setTaskKbIds: (taskId: string, kbIds: string[]) => Promise<void>
  // Task 8：会话级 KB 开关（per-task persist）
  setTaskKbEnabled: (taskId: string, enabled: boolean) => Promise<void>

  // Task 8：全局 KB 开关（settings 持久化 + 内存同步）
  globalKbEnabled: boolean
  setGlobalKbEnabled: (enabled: boolean) => Promise<void>

  // ---- 自动化 / 知识库（模块视图）----
  automations: Automation[]
  knowledgeBases: KnowledgeBase[]
  // v0.6.4：自动化 CRUD
  refreshAutomations: () => Promise<void>
  createAutomation: (input: { name: string; agentId: string; prompt: string; trigger: 'manual' | 'cron'; cronExpr?: string; modelId?: string }) => Promise<boolean>
  updateAutomation: (id: string, patch: Partial<Automation>) => Promise<boolean>
  removeAutomation: (id: string) => Promise<void>
  toggleAutomation: (id: string, status: 'active' | 'paused') => Promise<void>
  runAutomation: (id: string) => Promise<boolean>
  // v0.6.4：知识库 CRUD
  refreshKnowledge: () => Promise<void>
  addKnowledge: (input: { name: string; path: string; type?: 'file' | 'folder'; size?: number }) => Promise<boolean>
  removeKnowledge: (id: string) => Promise<void>

  // ---- 工作区管理（前端管理 + localStorage 持久化）----
  workspaces: Workspace[]
  activeWorkspaceId: string
  createWorkspace: () => Promise<void>
  removeWorkspace: (id: string) => void
  switchWorkspace: (id: string) => Promise<void>

  // ---- Phase A Task 2：工作区确认会话级持久 ----
  /** taskId → 用户已确认过工作区；已确认则后续触发跳过弹窗 */
  workspaceConfirmedForTask: Record<string, boolean>
  /** 标记某任务已确认当前工作区 */
  confirmWorkspace: (taskId: string) => void
  /** 重置确认状态；'*' 表示全部清空（切换工作区 / 重置 artifacts 目录时调用） */
  resetWorkspaceConfirm: (taskId: string) => void

  // ---- Agents / Skills / Mcps / Models ----
  agents: Agent[]
  skills: Skill[]
  mcps: McpServer[]
  models: LlmModel[]
  refreshCatalog: () => Promise<void>
  addModel: (model: LlmModel) => Promise<void>
  updateModel: (model: LlmModel) => Promise<void>
  removeModel: (id: string) => Promise<void>
  testModel: (req: TestModelRequest) => Promise<TestModelResult>

  // ---- v0.6.0 Agent / Skill / Mcp CRUD ----
  // Agent 编辑器
  agentEditorOpen: boolean
  editingAgent: Agent | null  // null=新建，非 null=编辑
  openAgentEditor: (agent?: Agent | null) => void
  closeAgentEditor: () => void
  addAgent: (input: AgentAddInput) => Promise<Agent | null>
  updateAgent: (id: string, patch: Partial<AgentAddInput>) => Promise<Agent | null>
  removeAgent: (id: string) => Promise<boolean>

  // Skill 编辑器
  skillEditorOpen: boolean
  editingSkill: Skill | null  // null=新建，非 null=编辑
  openSkillEditor: (skill?: Skill | null) => void
  closeSkillEditor: () => void
  addSkill: (input: SkillAddInput) => Promise<Skill | null>
  updateSkill: (patch: SkillUpdatePatch) => Promise<Skill | null>
  removeSkill: (id: string) => Promise<boolean>
  toggleSkillEnabled: (id: string, enabled: boolean) => Promise<void>
  importSkill: (dirPath?: string) => Promise<Skill | null>
  exportSkill: (id: string, targetDir?: string) => Promise<{ path: string; isZip: boolean; fileCount: number } | null>
  readSkillInstruction: (id: string) => Promise<string | null>

  // Mcp 编辑器
  mcpEditorOpen: boolean
  editingMcp: McpServer | null
  openMcpEditor: (mcp?: McpServer | null) => void
  closeMcpEditor: () => void
  addMcp: (input: McpAddInput) => Promise<McpServer | null>
  updateMcp: (id: string, patch: Partial<McpAddInput>) => Promise<McpServer | null>
  removeMcp: (id: string) => Promise<boolean>
  connectMcp: (id: string) => Promise<boolean>
  disconnectMcp: (id: string) => Promise<void>

  // Skill 市场
  marketSkills: MarketSearchResult[]
  marketLoading: boolean
  marketHasMore: boolean
  marketTotal: number
  marketPage: number
  marketPageSize: number
  marketQuery: string
  marketTags: string[]
  searchMarket: (query?: string, tags?: string[], page?: number) => Promise<void>
  installMarketSkill: (skillId: string) => Promise<boolean>
  // v0.6.1：SkillHub CLI
  marketCli: { installed: boolean; path?: string; version?: string } | null
  checkMarketCli: () => Promise<void>
  installMarketCli: () => Promise<void>
  // v0.15.0：市场增强（四标签页 + 详情）
  marketInstalled: MarketSearchResult[]
  marketFavorites: MarketSearchResult[]
  marketSources: MarketplaceSource[]
  marketDetail: SkillMetadata | null
  marketDetailOpen: boolean
  listInstalledMarket: () => Promise<void>
  listMarketFavorites: () => Promise<void>
  uninstallMarketSkill: (skillId: string) => Promise<void>
  toggleMarketFavorite: (skillId: string, favorited: boolean) => Promise<void>
  refreshMarketSources: () => Promise<void>
  openMarketDetail: (skill: MarketSearchResult | SkillMetadata) => Promise<void>
  closeMarketDetail: () => void

  // ---- v0.15.0 权限模型 ----
  permissionMode: PermissionMode
  permissionRules: ResolvedRules | null
  /** ★ v0.36.0（F6.1 / P9）：带来源与生效态的规则条目（面板消费） */
  permissionRuleEntries: PermissionRuleEntry[]
  /** ★ v0.36.0：规则拉取中（P9 五态之「加载」） */
  permissionRulesLoading: boolean
  getPermissionMode: () => Promise<void>
  setPermissionMode: (mode: PermissionMode) => Promise<void>
  refreshPermissionRules: () => Promise<void>
  /** ★ v0.36.0：`behavior` 缺省为 `allow`（保持既有调用点不变） */
  addPermissionRule: (rule: string, behavior?: PermissionRuleBehavior) => Promise<void>
  /** ★ v0.36.0：删除一条 **local** 规则（其余作用域只读，主进程会拒绝） */
  removePermissionRule: (entry: PermissionRuleEntry) => Promise<void>
  /** ★ v0.36.0：开关一条 **local** 规则的生效态 */
  setPermissionRuleEnabled: (entry: PermissionRuleEntry, enabled: boolean) => Promise<void>

  // ---- Pickers（Composer 中选择） ----
  selectedAgentId: string
  setSelectedAgent: (id: string) => void
  selectedSkillIds: string[]
  toggleSkill: (id: string) => void
  selectedMcpIds: string[]
  toggleMcp: (id: string) => void
  selectedModelId: string
  setSelectedModel: (id: string) => void
  openPicker: PickerKind | null
  setOpenPicker: (p: PickerKind | null) => void

  // ---- Command Palette ----
  cmdPaletteOpen: boolean
  setCmdPaletteOpen: (b: boolean) => void

  // ---- Memory ----
  memory: MemoryItem[]
  refreshMemory: (taskId: string) => Promise<void>
  toggleMemory: (taskId: string, id: string, enabled: boolean) => Promise<void>

  // ---- v0.15.x：真实 payload token 用量（system + messages + tools + memory injection） ----
  contextSize: {
    payloadTokens: number
    budget: number
    breakdown: {
      systemTokens: number
      messagesTokens: number
      toolsTokens: number
      memoryInjectionTokens?: number
    }
    modelContextWindow: number
    reportedAt: number
  } | null
  setContextSize: (size: AppState['contextSize']) => void
  /** v0.15.x：按需拉取任务真实 payload 估算（空闲/完成态也如实展示） */
  refreshContextSize: (taskId: string) => Promise<void>

  // ---- v0.23.1：当前任务的 LLM 前缀缓存命中统计（reason_end 事件累计） ----
  cacheUsage: {
    /** 命中缓存的输入 token 累计 */
    hitTokens: number
    /** 未命中缓存的输入 token 累计 */
    missTokens: number
    /** 是否收到过端点上报的缓存数据（false = 端点未报告，UI 不显示命中率） */
    reported: boolean
  } | null

  // ---- ReAct Trace ----
  steps: ReActStep[]
  refreshSteps: (taskId: string) => Promise<void>
  toggleStep: (id: string) => void
  appendStep: (step: ReActStep) => void
  updateStep: (step: ReActStep) => void

  // ---- v0.27.0 R1：流式文本增量缓冲（渲染加速通道，非数据源） ----
  /**
   * v0.31.0 B1：key 由二维升为**三维** —— `${taskId}:${scope}:${kind}`。
   * 此前只有 `${taskId}:${scope}`，思考与叙述会撞同一缓冲（「真思考进不了 UI」的次生因）。
   * seq / text 语义不变；类型无需改动，仅 key 语义变更。
   */
  streamBuffers: Record<string, { seq: number; text: string }>
  /** 收到 task:text-delta 时调用；接受顺序续写（seq===cur+1）或重启（seq===1 截断），乱序丢弃 */
  applyTextDelta: (payload: TaskTextDeltaPayload) => void
  /**
   * 权威内容落地后清除缓冲。
   * @param scope 省略 = 清该 task 全部作用域
   * @param kind  省略 = 清该 (task, scope) 下全部通道
   */
  clearStreamBuffer: (taskId: string, scope?: 'turn' | 'chat', kind?: TextDeltaKind) => void

  // ---- v0.14.0 Task 4：按工具维度的并行 Act 进度（per-requestId 聚合） ----
  /** 当前任务在飞行的工具进度（按 requestId 索引） */
  toolProgress: Record<string, ToolProgressEvent>
  /** UI 上某 task 当前的活跃进度（用于面板/列表展示） */
  activeProgressByTask: Record<string, ToolProgressEvent[]>

  /* ============================================================
   * v0.36.0（F4.1）— 并行子 agent 执行组（tasksSlice 认领）
   *
   * 数据源：task:subagent-progress 事件（父任务 → 渲染层）。
   * live-only：不落盘、不随 session.jsonl 回放重建（与压缩通告同口径，§11 登记）。
   * 步骤摘要走两条路：终态事件自带 stepSummary；运行中由 task:step 回流回填
   * （子任务的 step 也经 task:step 广播，按 childTaskId 反向定位）。
   * ============================================================ */
  /** parentTaskId → 子 agent 行（保持事件到达顺序） */
  subagentGroups: Record<string, SubagentChildView[]>
  /** 收到 task:subagent-progress 时 upsert 一行 */
  applySubagentProgress: (payload: SubagentProgressPayload) => void
  /** 子任务 step 回流 → 回填该行的 stepSummary */
  backfillSubagentStep: (childTaskId: string, summary: string) => void
  /** P5 卡「取消」：只中断该子任务 */
  cancelSubagent: (childTaskId: string) => Promise<void>
  /** P5 卡「重试该子任务」：复用 delegate 通道单发（产生新 childTaskId） */
  retrySubagent: (payload: { parentTaskId: string; agentId: string; objective: string }) => Promise<void>

  /* ============================================================
   * v0.38.0（A4/A5/A9）— 交互区投影事件（tasksSlice 认领）
   *
   * 数据源：`task:event` 中的 `turn_note`（阶段结论）/ `gate_blocked`（门禁通告），
   * 由 main 侧 `agent/engine/gate-channel.ts` 投递。
   *
   * 为什么单独存这两类事件：
   *   · 它们**不是** ConversationItem / ReActStep 的产物 —— 没有对应的落盘步骤
   *     结构，渲染层其余事件也各有专门通道（压缩走 ctxChip、失败走 toast、
   *     子 agent 走 subagentGroups），唯独这两类必须进
   *     `projectConversation(events)` 才能成为可渲染的块（NoteBlock / gate-blocked
   *     通告）。收口在投影层的唯一入口，避免渲染层再开第二条块构造路径。
   *   · live-only：与 subagentGroups 同口径（不落盘、不随 session.jsonl 回放重建）。
   *     区别是**按 taskId 分桶且切换任务不清空** —— 同一进程内切回去仍可见，
   *     只有重启才丢（switching 丢内容对"阶段结论"是致命的，故不做清空）。
   * ============================================================ */
  /** taskId → 待投影事件（仅 turn_note / gate_blocked，保持到达顺序） */
  flowEvents: Record<string, SessionEvent[]>
  /**
   * `task:event` 命中上述两类时追加（**唯一写入口**）。
   * 入参是裸 `ReActEvent`（IPC 不带落盘元数据）；id / seq / ts 由本函数补齐，
   * 保证投影层块 id 稳定（同一事件重投影恒得同一 id）。
   */
  appendFlowEvent: (taskId: string, event: ReActEvent) => void

  // ---- Task 9：任务侧边栏进度摘要（按 taskId 索引，独立持久化） ----
  taskProgress: Record<string, TaskProgress>
  /** 整体覆盖式写入（不触发派生计算；由 Main 推事件回流时直接调用） */
  setTaskProgress: (taskId: string, progress: TaskProgress) => void
  /** 局部更新：标记某 SubTask 完成（completed / failed） */
  updateTaskProgressStep: (taskId: string, stepId: string, status: TaskProgressStepStatus, label?: string) => void
  /** 局部更新：标记里程碑到达（含可选产物路径） */
  markTaskProgressMilestone: (taskId: string, milestoneId: string, artifactPath?: string) => void
  /** 局部更新：阶段切换（currentStage / overallPercentage） */
  setTaskProgressStage: (taskId: string, stage: string, overallPercentage: number, nextStepLabel?: string) => void
  /** getter：当前任务进度摘要（无则返回 undefined） */
  getTaskProgress: (taskId: string) => TaskProgress | undefined
  /** 应用启动时从主进程缓存恢复全部进度（避免页面切换 / 重启后丢失） */
  refreshTaskProgress: () => Promise<void>

  /** 派生：当前任务的对话流 */
  conversation: ConversationItem[]

  /* ============================================================
   * v0.31.0 B2 — 文件能力（fsSlice 认领，§5.4.4）
   * 唯一状态源：组件不得自持文件/文档副本（C-12 / §3.3 硬规则 3）
   * 文本**不在此**（正本 J12：文本真源是 CM6 EditorState）
   * ============================================================ */
  root: string | null
  /** 打开中的文档元数据（path → meta） */
  docs: Record<string, EditorDocMeta>
  /** 冲突中的路径 → ConflictInfo */
  conflicts: Record<string, ConflictInfo>
  /** 最近关闭的文档（浮窗空态用） */
  recentlyClosed: Array<{ path: string; closedAt: number }>
  /** 当前聚焦的文档路径 */
  activeDocPath: string | null
  /** 刷新文件树（B2 委托既有 refreshFiles；B5 接管为 tree） */
  refreshTree: () => Promise<void>
  /* ---- v0.36.0 B11/P1：文件树展开状态与懒加载 ---- */
  /** 节点展开覆盖表（undefined = 默认：顶层目录展开、COLLAPSED_DIRS 收起） */
  treeExpanded: Record<string, boolean>
  /** 懒加载目录缓存：path → 单层 FsNode[]（未加载的目录不在此表） */
  dirChildren: Record<string, FsNode[]>
  /** 正在懒加载的目录集合 */
  dirLoading: Record<string, boolean>
  /** 切换节点展开态；defaultOpen 与渲染层默认语义一致（B11/P1：一次点击即收起） */
  toggleTreeNode: (path: string, defaultOpen: boolean) => void
  /** 全部展开：对当前已加载树 BFS，展开所有目录节点 */
  expandAllTreeNodes: () => void
  /** 全部收起：清空展开覆盖表 */
  collapseAllTreeNodes: () => void
  /** 懒加载目录单层子项并入缓存；已加载或加载中则跳过 */
  loadTreeDir: (path: string) => Promise<void>
  /** 失效懒加载缓存（刷新/重命名/删除后调用） */
  invalidateDirCache: () => void
  /** 打开文档并据 `editable` 决定 Tab 是否进编辑态 */
  openDoc: (path: string, mode?: 'preview' | 'pinned' | 'edit') => Promise<void>
  /** 关闭文档；dirty / 保存中 → 返回 false（禁止静默丢弃，A5/A6） */
  closeDoc: (path: string) => boolean
  /** 丢弃改动并强制关闭（须先取得用户确认） */
  closeDocForce: (path: string) => void
  markDirty: (path: string, dirty: boolean) => void
  touchDoc: (path: string) => void
  setConflict: (path: string, c: ConflictInfo | null) => void
  setDocViewMode: (path: string, viewMode: EditorDocMeta['viewMode']) => void
  /** 保存文档（force = 走「覆盖磁盘」分支，跳过 CAS） */
  saveDoc: (path: string, opts?: { force?: boolean }) => Promise<SaveOutcome>
  /** 还原磁盘（丢弃我的改动） */
  revertDocToDisk: (path: string) => Promise<void>
  /** 重新探测（只读态出口）；文档 dirty 时不动 hash 基线 */
  reprobeDoc: (path: string) => Promise<void>
  /** v0.49.0（F-C2）：以手动指定编码重新加载文档（dirty / 保存中 → 拒绝并提示） */
  reopenDocWithEncoding: (path: string, encoding: TextEncoding) => Promise<void>

  // ---- 文件树 ----
  files: FsNode[]
  selectedFile: string | null
  selectedFileContent: string | null
  selectedFileLanguage: string
  setSelectedFile: (path: string | null) => Promise<void>
  refreshFiles: (taskId?: string) => Promise<void>

  /* ============================================================
   * v0.31.0 B3 — 交互区 flow 子状态（uiSlice 认领，正本 07 §2.2）
   * ============================================================ */
  flow: FlowUiState
  setFlowViewMode: (mode: FlowViewMode) => void
  setFlowShowThinking: (b: boolean) => void
  /** 置位即视为用户手动干预（userOpen 三态语义） */
  setBlockOpen: (blockId: string, open: boolean) => void
  setTurnCollapsed: (turnId: string, collapsed: boolean) => void

  // ---- Logs ----
  logs: LogEntry[]
  appendLog: (entry: LogEntry) => void
  refreshLogs: (taskId?: string) => Promise<void>

  // ---- Settings ----
  settingsOpen: boolean
  setSettingsOpen: (b: boolean) => void
  /** v0.11.0 F1102：设置弹窗 Tab（模型 / 工作区 / 外观 / 快捷键 / 高级） */
  settingsTab: SettingsTab
  setSettingsTab: (t: SettingsTab) => void

  // ---- 主题（v0.4.0） ----
  /** 用户选择的主题模式（'light' | 'dark' | 'system'） */
  theme: ThemeMode
  /** 系统当前实际主题（'system' 模式下用于解析 <html class="dark">） */
  systemTheme: ResolvedTheme
  /** 'system' 解析后的实际主题（dark 或 light），渲染层用它决定 <html class> */
  resolvedTheme: ResolvedTheme
  /** 切换主题并持久化（settings.json + localStorage + 原生界面） */
  setTheme: (t: ThemeMode) => Promise<void>
  /** 状态栏快捷循环：light → dark → system → light */
  cycleTheme: () => Promise<void>

  // ---- 界面语言（v0.29.0） ----
  /** 当前界面语言（首帧取 localStorage 预读，settings.json 由 init() 决策流校正） */
  language: Locale
  /** 切换界面语言并持久化（i18next + 文档属性 + localStorage + settings.json） */
  setLanguage: (l: Locale) => Promise<void>

  /* ============================================================
   * v0.32.0：Workbench Profile（插件模式）
   * 字段与行为定义见 `slices/profileSlice.ts` 的 `ProfileState`。
   * 这里重复声明而不是 `extends ProfileState`：AppState 是单一扁平契约，
   * 让「整个应用有哪几个状态键」在这一处可读可 diff。
   * ============================================================ */
  profiles: ProfileSummary[]
  activeProfileId: string
  profileSnapshot: CompositionSnapshot | null
  profileDegraded: Degradation[]
  profileLastReport: ActivationReport | null
  profileBusy: boolean
  profileLoaded: boolean
  /** profile 声明的 Dock 面板顺序；null = 不覆盖用户/智能体偏好 */
  profileDockTabs: DockTabId[] | null
  /** profile 声明的无任务首页模块页；null = 不覆盖。
   * v0.33.0 起放宽为 `string`：内置六名 或 `module:<id>`（插件贡献的首页模块）。 */
  profileHomeModule: string | null
  /** profile 声明的 Composer chips（点击后填入草稿） */
  profileComposerChips: string[]
  /** v0.36.0（B11/P3-b）：工作台级插件白名单；null = 未声明（不过滤） */
  profilePluginRefs: string[] | null
  /**
   * v0.33.0：可渲染的面板 Tab（来自 `profile:slots` 的 `ui.panel` 条目）。
   * 消费者是 `Inspector.tsx`；顺序真源是 manifest 的 `position`。
   */
  profilePanels: PanelTab[]
  /** v0.33.0：token 覆盖（只覆盖已存在 token，见 theme-tokens.ts 的白名单） */
  themeOverrides: ThemeTokens
  loadProfiles: () => Promise<void>
  switchProfile: (id: string) => Promise<boolean>
  applyProfileToView: (snapshot: CompositionSnapshot | null) => void
  applySlotDerivations: (slots: Partial<Record<SlotKind, SlotEntry[]>>) => void
  subscribeProfileChanges: () => () => void

  /* ============================================================
   * v0.33.0：插件注册表（插件插拔能力）
   * v0.35.0：+ 代码插件运行期（作用域 / 视图 Tab / 诊断 / 脚手架）
   * 字段与行为定义见 `slices/pluginSlice.ts` 的 `PluginState`。
   * ============================================================ */
  plugins: PluginSummary[]
  pluginsLoaded: boolean
  pluginsBusy: boolean
  pluginScope: 'workspace' | 'global'
  /** 插件**代码视图** → 渲染层 Tab（与 `profilePanels` 分两路，见 slice 头注释） */
  pluginViews: PanelTab[]
  pluginRuntime: PluginRuntimeStatus[]
  pluginShadowed: Array<{ id: string; by: PluginSource }>
  pluginOpenViews: number
  loadPlugins: () => Promise<void>
  setPluginScope: (scope: 'workspace' | 'global') => Promise<void>
  setPluginEnabled: (id: string, enabled: boolean, scope?: 'workspace' | 'global') => Promise<boolean>
  uninstallPlugin: (id: string, opts?: { purgeData?: boolean }) => Promise<boolean>
  installPlugin: (opts?: {
    zipPath?: string
    confirmed?: boolean
    overwrite?: boolean
  }) => Promise<PluginInstallZipResult>
  rescanPlugins: () => Promise<void>
  openPluginsDir: (scope?: 'workspace' | 'global') => Promise<void>
  exportPluginSample: (id: string) => Promise<void>
  scaffoldPlugin: (input: {
    id: string
    name: string
    kind: string
    scope: 'workspace' | 'global'
  }) => Promise<boolean>
  loadPluginRuntime: () => Promise<void>
  refreshPluginViews: () => Promise<void>
  subscribeViewOpenRequest: () => () => void
  subscribePluginChanges: () => () => void

  // ---- 初始化 ----
  init: () => Promise<void>

  // ---- 事件订阅 ----
  subscribeAll: () => () => void
}
