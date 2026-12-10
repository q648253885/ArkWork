# ArkWork 项目总览

| 项 | 值 |
|---|---|
| 用途 | **项目总览**：定位、技术栈、核心架构、版本与工程约定。回答「这是什么、怎么组织、按什么规矩改」 |
| 何时读 | 每个版本开场（与 `PROJECT-MAP.md`、`CHANGELOG.md`、`BACKLOG.md` 一起） |
| 建立 | 2026-09-25（v0.37.0）—— 此前本仓只有「变更日志」与「欠账总账」两份全局文档 |
| 当前版本 | 见 `CHANGELOG.md` 发布索引末行（唯一版本真源 = `app/package.json` 的 `version`） |

---

## 一、这是什么

**ArkWork** 是一个 **agent 工作台**（本地优先桌面应用）：用户用自然语言下达任务，模型以 **ReAct** 循环自主执行（读写文件、跑命令、调工具、操控插件面板），并在执行过程中维护一份**可见、可干预、可续聊**的任务清单。

三个设计取向：

1. **把过程摊开**：思考 / 工具调用 / 结论分层呈现，用户随时能看到「正在做什么、做到哪」。
2. **把控制权给模型**：任务模式（对话 / 计划 / 规格）由**模型自选**，UI 只显示只读徽标；不提供 T2/T3/T4 之类的人工档位下拉。
3. **本地优先**：数据落在本机（`~/Library/Application Support/ArkWork/`），插件可离线运行，模型可接局域网端点。

## 二、技术栈

| 层 | 选型 |
|---|---|
| 桌面容器 | Electron（主进程 + 渲染进程 + preload） |
| 语言 | TypeScript（严格；**双 tsconfig**：`tsconfig.node.json` / `tsconfig.web.json`） |
| 构建 | electron-vite（`npm run build` / `build:dir` / `build:mac` / `build:win`） |
| 渲染层 | React + Tailwind（token 全部来自 `renderer/styles/globals.css`） |
| 测试 | `node:test` + tsx（统一入口 `app/scripts/run-tests.mjs`；electron 走 `src/test/electron-mock-loader.mjs` 桩） |
| 文件监听 | chokidar（批次聚合 + 自写/agent 写盘双登记表） |
| 插件运行时 | Host 侧 `utilityProcess` 子进程 + Client 侧 `iframe sandbox` |
| 打包 | electron-builder（mac dmg/zip、Windows 免安装 zip） |

## 三、核心架构（四块）

### 3.1 引擎：ReAct 循环（`main/agent/`）

```
Reason（含子阶段） → Act（工具执行） → 阶段门禁 / 完成门禁 → 下一轮
```

- 阶段实现拆分在 `agent/engine/`（`loop` / `reason-phase` / `act` / `turn-end` / `gates` / `abort` / `run-setup` / `messages`）。
- **统一完成门禁 `guardFinish()`**（v0.37.0）：覆盖 `task_complete` / 最终答复 / 超迭代 / 用户中止四条收尾路径 —— 此前只挂 `task_complete`，模型不调它就完全绕过。
- **规划通道（Planner Pass，v0.39.0 · `agent/planning/`）**：一条**不带工具、短上下文、独立于 ReAct 轮次**的 LLM 调用，专做「现在该做什么、按什么顺序做」。四个接线点：开局 / 连续失败达阈值 / 清单陈旧 ≥10 轮 / 用户新指令；**全部失败静默回落既有链**，不影响正常模型。配套**统一解析器**（5 层降级 JSON→fence→repair→checklist→outline）兜住「模型不会 tool calling」的弱模型场景。
- **正文工具降级通道（v0.41.0 · `agent/engine/prose-tool-call.ts`）**：Ollama 形态 + qwen3.5 模型不发原生 tool_calls 时（把工具调用 JSON 写进正文），引擎开启请求级 think（ollama 原生通道，思考走独立字段）+ 从正文提取工具调用 JSON（扁平键/白名单防幻觉/去重）**代为真实执行**；谓词默认关闭，其余模型零变化（D208）。
- **清单操作通道（PlanOps，v0.40.0 · `agent/planning/ops/`）**：规划通道只管「清单怎么**生成**」，而修改 / 完成确认 / 取消 / 重新规划仍只能靠模型在主循环里顺手发一个 `task_plan` 原生 tool_call —— 一旦模型的 tool_call 能力不可用，清单**永久停摆**（实测：21 轮空转 / 连续空响应）。PlanOps 让这四类操作各自成为一次**独立的、不带工具的、短上下文**窄请求，输出走既有五层降级解析器，**不依赖 function calling**。节流三件套：每 run 预算上限 10 · 同类操作轮间隔 ≥3 · 清单指纹未变不落库；**预算判定优先于一切豁免**。
  - 主循环两处接线：**轮首 tick**（每轮依据上一轮客观事实判定）+ **空回合兜底**（`pauseForEmptyResponses` 之前先给清单一次推进机会）。
  - `task_plan` 工具**保留但降级为可选快路径**（模型可见文案不再要求「必须调用」）——强模型继续用效果好，弱模型不用它清单照样推进。
- **提示词四层**：L0 静态不变量 · L1 每轮注入（清单快照 + 恢复点）· L2 输出层次契约 · L3 运行期瞬时提示。
- **工作区指令源（v0.47.0 · AGENTS.md Codex 兼容）**：全局 `~/.codex/AGENTS.md` + `~/.arkwork/*` + workspace 祖先链 root-down 拼接 → L0 system 段（run-static，32KiB 合并预算）；工作区子目录嵌套指令在 file-* 工具触达后经 L3 瞬时通道就近注入（同 run 去重）；优先级契约 = **用户当前消息 > AGENTS.md 指令 > memory.md**。单一事实源 `main/agent/instruction-sources.ts`，管理面在 设置→工作区「指令源」卡（`settings:instruction-sources` IPC）。
- **弱模型救援与限频（v0.48.0）**：① **形状非法回执出路（D223）** —— task_plan 形状非法（items 空 / status 非法值）的拦截回执按账本现状分场给出路（`ledger/hint.ts` `invalidShapeSuffixOf`，与 D212 `endgameSuffixOf` 同款真值表纪律）—— 此前只讲「哪里错」不讲「怎么办」，弱模型同参重试到 5 次耗尽；② **模型级限频三层防线** —— 客户端节流（`main/llm/rate-limit.ts`，模型编辑器可配 最小调用间隔/最大并发，未配置 = 直通同一引用零变化）→ 429 尊重 Retry-After（`extractRetryAfterMs` 经 `retryCore.delayFor` 注入，60s 封顶）→ 既有固定退避兜底。
- **OpenAI 协议对象形态 arguments 容错（v0.48.1 · D224/D225）**：兼容网关返回**对象形态** `tool_calls[].function.arguments`（SDK 类型标注 string 只是编译期约束），`normalizeToolCalls` 曾静默降级 `{}` → task_plan items 消失；现对象形态直接采用（字符串路径逐字节不变）。act.ts 形状报错分场回显引擎实收参数 + items 双重编码自动抢救。**关键否决（D226）**：qwen3.8 正文降级谓词扩展经用户澄清证伪关闭 —— 真机为 OpenAI 协议且原生 tool_calls 通达，正文通道不适用，谓词维持 `qwen3.5` 不扩（TC-PTC-013 反向断言钉死）。
- **弱模型 tool-call 韧性层（v0.48.2 · D228/D229/D230，业界调研驱动）**：qwen3.8 27b 等**任意协议**的弱端点反复同参空转的系统性收口，**协议无关 / 模型无关**（不做端点与模型名单门控）。三线：① **参数修复管道收口（D228，`llm/normalize.ts`）** —— `peelDoubleEncodedArgs` 双重编码剥离 + `closeTruncatedJson` 字符串感知括号栈闭合截断 JSON（限长 200k）+ 修复阶梯 + length 安全阀（`finishReason==='length'` 不开补全，Pi 原则）；② **触发式降级（D229，`prose-tool-call.ts` + `loop.ts`）** —— `ProseFallbackTrigger` 以**运行时行为**为信号（连续 3 次工具调用失败翻转激活 prose 正文提取通道，健康清零、单向不回切、`consumeActivation()` 消费型），替代按模型名单的静态谓词判定；③ **同参熔断提前（D230，`loop.ts` + `policy.ts` + `plan-ops-tick.ts`）** —— task_plan 同签名计数 ≥3（原 5/5 耗尽才拦）→ observation 附「🛑 清单代管」+ PlanOps 轮首强制 update（force 豁免冷却不豁免预算，O7 先例）。业界参照：Cline `consecutiveMistakeCount` / OpenHands `StuckDetector` / vLLM 截断补全 / Pi length 安全阀。**实机回传补遗（2026-10-26 · D231/D232）**：① D231 代管链三断点贯通（`duplicateExempt` 豁免指纹 duplicate 拒绝【主断点】/ 熔断判定去 `r.ok` 门 / 5/5 被拦同样置位 + 回执代管宣告）；② D232 PlanOps update prompt 补录引导三条（event 事实必须补录成新项、禁凭「打算做」编造、新补录项禁直接标 done）——治「正在执行的任务没有在清单内」；③ V-482-01 正向证据（D225 分场自诊断 + D227 转义回显使模型自纠的实机闭环，非缺陷）；④ **D233 思考吞正文防线（F7a–d，第三轮回传）**：「代码只出现在思考块、交互区无正文、模型自以为已输出」根治 —— F7a `contentSwallowedByTruncation` 截断吞正文标记（openai.ts 三处解析 + reason-phase 提额重试 + 人话回执）/ F7b 空正文 task_complete 守卫（引导上限 2 次防死循环）/ F7c system prompt answer-channel 契约段（正式回答必须写在回复正文里，order 530）/ F7d UI 提示条裁剪（引擎侧已闭环）。
- **Windows 工具能力对齐（v0.48.3 · D234–D244/D246 修复 + D245 评估登记，mac 行为零变更）**：定点平台审计五根因族 → F1 shell win32 分支 `chcp 65001`（UTF-8 代码页，posix 逐字节不变）+ F2 `killTree` 树杀（`taskkill /T /F`，杜绝残留句柄致 EBUSY）+ F3 运行环境段（`system/platform-brief.ts` 单一事实源，提示词平台感知，两端都注入）+ F4 权限命令宇宙补 Windows（`dir/type/findstr` 等只读白名单；`del/erase/rd/reg` 与 `rm` 同级同路径；`format/diskpart` 进 reject；baseCommand 剥 `\`；`nul` 设备豁免）+ F5 PROTECTED_PATHS 消费点平台归一化（仅 win32 折 `\` 为 `/`，posix 原样防 `a\.env` 误报 —— 修「守卫恒假」纪律㉚形态）+ F6 写入链锁重试（`fs/atomic-rename.ts` `withLockRetry` 单一事实源：db.ts 行为同款迁移 + writeText/file-writer 接入，治 Windows 杀毒/索引/OneDrive 瞬时持锁）+ F7 `isInsideRoot` 平台感知（win32 大小写不敏感）+ F8 参数通道 Windows 路径容错三腿（孤反斜杠 doubling 修复档 / `_raw` 通用诊断推广至全部工具 / path 控制字符终点守卫 —— 根治反斜杠路径致「path 不能为空」同错死循环）。
- **结论去重与清单复活（v0.48.4 · D247/D248，方案 B）**：① **F1 turn_note 同内容去重** —— `turn-note-policy.ts` 新增去重组（滚动窗口 `NOTE_DEDUP_WINDOW=8` / 保守归一化 trim+连续空白折叠，不做大小写折叠防误伤 / **只记成功投递**，被拒不入窗），act 层 emit 前查重，dup → softFail 回执附「最近一次已投递内容 + 出路指引」（继续在途工作 / task_complete 收尾 / 有新进展再投）+ `dupStreak` 观测；`calledNoteThisRound` 只统计执行成功的投递（被拒重复不重置 note-policy 停滞计数）；run 作用域不跨续聊持久化。② **F2 cancelled 模型面复活** —— 仅 task_plan **一条通道**放行 `cancelled → todo/doing`：diffPlan 复活支 + plan-commit reopen 同款落库（`setStatus(force=true)` 跳过 I8/转换表但**保留 I1/I6 全部不变量** + 清 `completedAt` + `appendLog(op:'reopen')` 留痕），摘要单独计「恢复 N 项」；转换表（types.ts）共享真源不动。③ **F2a 终态保护告警** —— done/failed/skipped → 非终态仍拦但必产 warning「已完成/失败/跳过，不能直接改回进行中（确需重做请以新项提交）」，消除静默。
- **写入链收口 + 任务面板三层分区 + 文件编码（v0.49.0 · D249/D250）**：① **D249 Windows 写入必失败** —— `ensureParentDir` 手工切片只认 `/`，win32 反斜杠绝对路径 parent 恒空 → 父目录从不创建；改 `path.dirname()` 纯函数 `parentDirOf`（posix 逐字节不变，TC-PDIR-001…010）。② **F-B 任务面板两 Tab 退役** —— `round-filter.buildRoundIndex` 判据在账本 replan 断链时大量行落「历史」档 → 默认 Tab 空掉；用户裁决移除两 Tab → 单一清单三层分区（待执行/正在执行/已完成，`plan-sections.ts` 11 态全枚举纯函数 + 分区内序号；needs_human 并入 active 层；TC-PSN-001…007）。③ **F-C 文件编码** —— 写路径恒 UTF-8（既有行为契约钉住）；agent `file-reader` 去硬编码 utf-8 → `fs/text.detectEncoding` 自动判码 + binary 防线（D250）；查看器状态条编码下拉手动选码（`TextProbeDeps.encodingOverride` 全分支透传 + `fsSlice.reopenDocWithEncoding`，dirty 拒绝重载；强制 UTF-8 但字节非法 → INVALID UTF-8 只读挡写路径防 U+FFFD 写回；TC-ENC/TC-TEXT-011…015）。

- **长文本参数宽松重写（v0.49.1 · D251）**：弱模型把多行正文的**裸换行 / 裸引号**直接塞进 `arguments` 字符串值（JSON 规范禁止）→ `JSON.parse` 必败 → `_raw` 降级后工具报「参数非法」→ 同参死循环（真机 Windows / qwen3.8 27b 写 markdown 手册）。`llm/normalize.ts` 修复阶梯**追加第五档**「宽松 JSON 重写」：字符串内 C0 转义、裸引号按 `, } ] :` 结构判定、缺逗号补 / 尾逗号剥、缺外层 `{}` 补（另含智能引号与孤反斜杠组合候选）；产物必须是合法 JSON 对象，否则维持 `_raw`；2MB 上限，`finish_reason=length` 仍不补全。配套 `ipc/fs.ts` 补 `TextEncoding` 导入（D252，v0.49.0 tsc 存量红）。

- **跨平台 shell 收敛 + 写入类技能退役 + browser 补齐（v0.50.0 · D253/D254）**：① **工具面收敛决策（用户裁决「去除写入类」）** —— `file-writer` / `file-editor` 全链路退役（种子 / registry / 引擎引导 / 伪调用白名单 / 阶段门禁），文件写入统一走 shell；新 `agent/skills/shell-runner.ts` 为平台选择单一事实源（win32 优先 pwsh、ENOENT 回退 powershell.exe 5.1，`-NoProfile -NonInteractive -ExecutionPolicy Bypass` + UTF-8 输出编码 + `$LASTEXITCODE` 退出码映射；posix `sh -c` **逐字节不变**，mac 零变更契约 TC-SHELL-008 反向钉死）。② **PowerShell 命令宇宙** —— permissions.ts 四级分级补 cmdlet（只读白名单 / 轻写 Set-Content 族 / 高风险 Remove-Item 族 / reject Format-Volume·Clear-Disk），baseCommand 小写归一；**D253** cmdlet 模式加 `i` 标志（大小写不敏感）。③ **browser 五能力** —— wait text/url 条件、hover、text（UNTRUSTED）、network（环形 200）、download（环形 50）。④ 被否决方案：保留 file-writer 改造（修复而非退役）—— 用户明确选退役，理由是 v0.48.x 八连修后写入链仍是缺陷重灾区；llm-normalize 修复阶梯对 file-writer 的引用仅作普通工具名（scope-out）。⑤ **D254** 教训：新正则字符类含裸引号会打乱 source-guard 注释剥离器的字符串状态跟踪（TC-WIRE-008 源码守卫误报）—— 源码扫描契约测试的载体文件禁写裸引号正则。

- **写入职责从 shell 收回内置通道（v0.51.0 · D255，反转 v0.50.0 决策）**：v0.50.0 实机（Windows + qwen3.8 27b）写入文件仍持续失败（PowerShell 转义歧义 / 16KB 命令长度 / 15s 超时 / 同签名 5 次拦截）——业界对标（Codex apply_patch、DeepSeek Harness dsh write/edit、Claude Code Write）一致做法是**内置工具直写、shell 只留构建运行**，故 file-writer / file-editor 全链路恢复并增强：① **append 分块写**（大文件先写首块、后续 append=true 追加，绕开单轮输出长度与超时）；② 单次 2MiB 上限 + **写后字节校验**（防杀毒/云同步截断，Claude Code 范式）；③ file-editor **判码编辑**（GBK 可编辑、写回恒 UTF-8）+ **CRLF 容错**（LF oldStr 命中 CRLF 文件，Windows 痛点）；④ 既有防线保留（D246 控制字符路径 / D243 锁重试 / D249 dirname 父目录 / 受保护路径 / plan 禁写）。⑤ **shell 签名预算 per-tool override**：`budget-limits.ts` 叶子模块 `effectiveSignatureLimitOf`（shell 20 / 其余 5）——幂等安装/构建重试不再撞 5 次拦截。⑥ 引导面同步：seed 三份 prompt 工具层级改写（shell 写文件禁令）、platform-brief win32 写文件指引改 file 工具、shell 文件操作守卫恢复写类拦截（sed -i / tee / Set-Content → file 工具）。被否决方案：Codex freeform 文本协议（qwen3.8 OpenAI 协议网关不支持 custom tool）。实机欠账 L-51-01：Windows + qwen3.8 27b 端到端待用户复测。

### 3.2 任务：TaskGraph + **TaskLedger**（v0.37.0 分界）

| | TaskGraph（`agent/graph/`，v0.30.0 引入） | **TaskLedger**（`agent/ledger/`，v0.37.0 新增） |
|---|---|---|
| 定位 | 富语义任务图（节点 / 依赖 / 验收 / 证据），tier ≥ 2 的能力层 | 清单（planItems）的**唯一真相源** |
| 写 | 由账本经 `mirror` 算子**单向下推** | **唯一写入口** `ledger.mutate()`（per-task 串行锁 + `revision` 乐观锁 + tmp+rename 原子落盘） |
| 读 | 图视图 | `project.ts` 投影为 `planItems`（**UI 与提示词都从这里读**） |
| 落盘 | `graph.json` | `.arkwork/ledger/{taskId}.json` |

**状态机 9 态**：`pending / running / paused / blocked / verifying / done / failed / cancelled / skipped`。
**关键不变量**：最多一项 running（spec 除外）· 缺验收降级 `verifying`（**v0.43.0 推广为全模式：done 需 artifact，缺则降级**）· 终态不可逆 · 父 `done` 需子全终态 · `blocked` 必带人话理由。

**v0.43.0 轮次与本轮目标**：账本增 `round`（当前轮次）+ `item.round`（所属轮次）+ `goal`（本轮目标简介）；**plan-commit 含新建项且账本原有项 → 轮次 +1**（首次建计划不晋升），`goal = reason` 并经 `reconcilePlanItemsToGraph` 下推 `graph.goal` → 面板标题与「本轮任务 / 全部任务」两 Tab 据此分区；面板默认档 = 「本轮任务」，「本轮」判据取自**账本快照**（`item.round === file.round`）+ `T-NN` 序号兜底（无从归属者归历史，只进「全部任务」；**读路径 `normalizeLedger` 必须保留 `round`**，否则读→规范化→写回会抹平轮次）；状态变更/replan 缺理由被门禁拒绝，replan 依据发 `turn_note` 入交互区。

**v0.39.0 在全生命周期上补齐的四件事**：

| 环节 | 能力 | 关键点 |
|---|---|---|
| 子任务 | `parent` 引用（`#序号` / id / 文本前缀三种写法） | 层级**最多两层**；判据唯一执法点在 `ops.ts`（解析 → 判层级 → 落盘三步，D185） |
| 重做 | `reopen` 算子 | 终态 → 进行中，`log` 留 `from`/`to`/`by`/理由四项；非终态项拒绝（「没做成过谈不上重做」） |
| 失败后重思考 | 失败摘要 + 阈值重排 | 摘要含「哪一步 / 失败几次 / **下一步建议**」（`digest.ts`）；同一 `itemId+tool` 连满 2 次触发规划通道重排 |
| 归档可追溯 | 审计 JSONL + 终态快照 | 环形 `log[]` 之外**永久追加** `audit.jsonl`；`sealLedger` 即归档（五条终态路径零遗漏），幂等（D187） |

**中断 ≠ 取消**（v0.37.0 修复的核心语义）：

| 用户动作 | 处置 | 未完成项 |
|---|---|---|
| 中断 / 暂停 | `park` | running → `paused`；pending **原样保留**；写恢复点 |
| 明确取消 | `discard` | 未完成项 → `cancelled` |

**续聊不重做**的三道保险：① `ensureLedger()` **已存在绝不重建**；② 恢复点按**产出物**判定（存在且校验通过 → `done`；不存在 → `pending` + attempts+1；无产出物声明 → 保持 `paused`）；③ 账本投影覆盖内存 `task.planItems`。

### 3.3 记忆：L1–L4 分层（`main/memory/`）

| 层 | 内容 | 落盘 |
|---|---|---|
| L1 | 工作记忆（当前会话 JSONL，含 reasoning 双通道） | 任务目录 |
| L2 | 会话级记忆（压缩 / 去重） | 任务目录 |
| L3 | 巩固（`l3b-archive` → `l3a-consolidate`） | **Agent 空间** |
| L4 | 合成（`l4-synthesize` → `distill-evaluate` → `skill-forge`，按周期触发） | **Agent 空间**；用户偏好归 Agent 空间，`memory.md` 归工作区 |

L2 以上按周期与任务终态触发，巩固结果经**暂存区**在下次运行生效，失败零写入。

### 3.4 插件与工作台（`main/plugins/` · `main/profile/`）

- **九类插槽**：`agent` / `tool` / `ui.panel` / `ui.renderer` / `ui.action` / `ui.homeModule` / `ui.theme` / `data` / `auto`。
- **三级作用域**：`bundled < global < workspace`；启用与副作用走**可逆 effect 账本**。
- **代码插件**：Host 侧跑在 `utilityProcess` 子进程（崩溃判死 + 双超时），Client 侧 `iframe sandbox`；能力经**能力网关**（`cap` 声明 ↔ 权限表结构对等）。
- 已知欠账（未接线项）见 `BACKLOG.md` 四·B 的 L-34-11…15 / L-35-04。

## 四、版本与工程约定

### 4.1 版本策略

- **版本号 = git tag = 应用版本号**（`app/package.json` 的 `version` 是唯一真源）。
- **版本克制**：仅 UI 或功能**大规模升级**才升大版本；小修走 `x.y.z` 补丁版。
- **文档先行**：架构级变更先出 `docs/versions/<ver>/`（`01-research` / `00-release-goal` / `02-prd` / `04-system-design`），门禁 `bin/validate_version_docs.py <ver>` 未过**禁写代码**。
- **测透再交**：用例库**累积继承** —— 最新版本的测试必须包含上一版本的全部用例；**冒烟全绿才展开详测**。
- **低配适配（v0.46.0 PERF-2）**：perf-lite 三态（auto/on/off）热生效；软渲染判定粘滞化（perf-cache.json）→ 次轮启动关硬件加速 + V8 堆上限；存储读缓存/流式投影结构共享/IPC 瘦身构成性能基线 —— 改动热路径（l1.jsonl / tasks.json / act_end 广播 / TurnList 投影）前先读 `docs/versions/v0.46.0/04-system-design.md`。
- **交付即用**：必须产出打包好的成品（`.app` / dmg / zip）。
- **环节闭环**：文档 → 开发 → 测试 → 交付，缺一不可。
- **收尾必落 git**（**先请用户确认**）：确认 → commit → tag → push。

### 4.2 用例与缺陷登记

- 用例 ID 形如 `TC-<组>-NNN`，**组内编号必须连续**（门禁把守）。
- 缺陷 ID 形如 `D<nnn>`，**连续且必须用标准表行** `| **D1xx** | … |` 登记（只在正文提及不算）。
- 用例矩阵 `testcases/00-cumulative-matrix.md` 的 §一 / §三 / §四 每版收尾必须用**逐文件实测**重写，**禁止批次累加报账**。
- 累计用例数（v0.37.0 起可对账）：`v0.36.0 2017 → v0.36.4 +80 → v0.36.5 +13 → v0.36.6 +8 → v0.37.0 +48 = 2166 → v0.38.x → v0.39.0 = 2370 → v0.40.0 +26 + 1 改写 = 2397 → v0.41.0 +48 + 3 改写 = 2445 → v0.42.0 +25 + 2 改写 = 2470 → v0.42.1 +7 + 1 改写 = 2477 → v0.42.2 +5 + 2 改写 = 2482 → v0.43.0 +9（TC-V043-001…009）+ 9（TC-ROUND-001…009）+ 4 回填 + 7 改写 = **2503**`（执行口径，已扣 runner `EXCLUSIONS` 1 条）；`→ v0.43.1 = 2515 → v0.44.0 = 2527 → v0.44.1 = 2536 → v0.45.0 = 2555 → v0.46.0 = 2596 → v0.46.1 = 2599 → v0.47.0 = 2612 → v0.48.0 +21（TC-PEM 4 / TC-RL 8 / TC-RLA 3 / TC-RA 6）+ 1 改写 = **2633**（231 文件，执行口径 2632）`；`→ v0.48.1 +6（TC-LN-016/017/018 + TC-PEM-005/006/007）+ 1 改写 = 2639 → v0.48.2 +8（TC-LN-041/042/043 + TC-PTC-017/018 + TC-PTL-007 + TC-OPS-028 + TC-OPS-029）+ 6 改写 = 2647 → D233 第三轮补遗 +6（模块 AM TC-SWALLOW-001…006）= **2653**（231 文件，执行口径 2652）`；`→ v0.48.3 +36（模块 AN TC-WIN-001…027 五载体 + 既有组扩展 9：TC-LN-044/045/046 + TC-FW-001/002 + TC-GUARD-013/014 + TC-WRITE-011/012）+ 1 改写 = **2689**（236 文件，执行口径 2688）`；`→ v0.48.4 +20（模块 AO TC-TND-001…006 去重纯函数 / TC-PDIFF-018 复活放行·019 终态边界 / 模块 AQ TC-REV-001…005 真账本复活 / 模块 AR TC-V484-001…007 接线契约）+ 1 改写（TC-PDIFF-010 钉 F2a warning）+ 存量 17 条补登记（TC-PDIFF-001…017 门禁组内连续性）= **2709**（238 文件，执行口径 2708）`。

### 4.3 代码纪律（改前必读，完整版见 `BACKLOG.md` §纪律区）

- **单一事实源**：白名单 / 枚举 / 平台判定 / 设计 token / 快捷键 / 注释剥离器 —— 每类只许一个真源。
- **接线类代码必须有「接线契约」用例**：断言**调用点存在**且**顺序正确**（函数全对但没人调 = 死代码）。
- **静默退化是复合缺陷的粘合剂**：容错路径必须在诊断通道留人话。
- **契约测试**：源码守卫断言前必须**剥注释**（唯一真源 `@shared/utils/source-guard`）；区分**形状校验**与**语义校验**。
- **语义变更必须同步改写既有契约**，且肯定/否定两条腿都钉 + 做反向核验（注入真实违规确认报红）。
- **降级路径三条件**：结果必被消费 · 必回退次级持久层 · 下游判据双通道对账。
- **「测试红」先分诊**是代码红还是环境/夹具红（抖动类：重复运行 + 换用例判定，并把测量证据写进报告）。
- **UI 文案**：面向用户的范围**包含插件自带界面**；禁 emoji 图标；快捷键只写逻辑和弦。

## 五、常见入口

| 我要… | 去哪 |
|---|---|
| 知道当前版本与主题 | `CHANGELOG.md` 发布索引 |
| 知道有哪些欠账与硬纪律 | `BACKLOG.md`（§纪律区 + 四·X 各版遗留） |
| 知道代码**现在**长什么样 | `ARCHITECTURE-ASBUILT.md` |
| 找目录 / 找命令 | `PROJECT-MAP.md` |
| 看清某版的设计与验收 | `docs/versions/<版本>/` |
| 查某版缺陷编号 | 该版 `testcases/00-cumulative-matrix.md` §三 |
