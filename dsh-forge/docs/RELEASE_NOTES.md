## v1.7.0

### 新增

- 可选 SQLite 跨进程工作区租约，支持续租、崩溃恢复与任务取消。
- 受控 ProjectWorkspace 和 BuildWorkspace 写入支持 fencing 校验，拒绝过期租约发布文件。
- 可选持久化费用预算，支持跨进程预留、结算、超额拒绝与中断后的人工对账。
- 插件配置可传入工作区锁和预算参数，新增对应测试与使用说明。

### 升级与边界

- 默认行为保持兼容。跨进程锁需配置 `workspaceLockDbPath`，预算需配置 `budgetDbPath`、`budgetLimitMicros` 和 `estimateCostMicros`。
- 预算执行器必须实际执行提供商费用上限。当前 DSH 原生执行器尚未声明支持该能力，启用预算后会拒绝不支持的执行器。
- 直接文件系统写入不受 fencing 保护。真实模型长任务、外部 REA 服务与目标机器部署仍需单独验收。
- 备份工作流数据库和外置产物后升级。回滚时保留锁与预算数据库以供审计和对账。

### 验证

- `npm run check` 442 项通过，密钥扫描通过。Windows、Ubuntu、Node 22/24、DSH 冒烟与容器隔离 CI 通过。
- 发布资产采用 npm tarball 和配套 SHA-256 校验文件。

## v1.6.1

本版修复 DSH 兼容性声明与当前 REA 提供器未接入的问题，适用于实测的 DSH `0.4.1-alpha.1`。

### 修复

- **DSH 版本门禁**：`package.json.engines` 新增 `"dsh": "^0.4.1-alpha.1"`（保留 `"node": ">=22.13.0"`），未来 DSH 超出已验证范围时宿主可返回 `incompatible-version`，不再静默加载到未验证版本。
- **REA 提供器自动接入**：`apply()` 在存在 DSH `tools` 服务时自动注册 `rea-workbench` 提供器，动态读取当前调用 Agent 作用域内的 `mcp__rea__*` 工具；当前已安装的 `dsh-rea-workbench` 无需额外配置即可为 Function Analysis、Reference Analysis（Xrefs/Callers/Callees）、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis 提供路由。
- **提供器能力按域健康检查**：`ReaEngine.capabilitiesWithHealth()` 依据当前 Agent 可见的实际 MCP 工具报告每一能力域的 `available` 与 `provider_health`；单个能力缺少工具不会再把整个提供器的其他能力误报为不可用。
- **工具选择与只读默认授权**：`forge_rea input` 支持 `{tool: "analyze_function", args: {...}}` 或 `input.tool` 在能力允许集合中选择具体 MCP 工具。默认授权仅放行本地有界分析和只读映射工具；写/系统工具（如 `observe_native_calls`、`instrument_with_frida`）必须由宿主提供 `reaAuthorizer` 并遵守工作台自身门禁/创造模式授权。
- **显式禁用/自定义**：`apply(ctx, { autoReaTools: false })` 可关闭自动提供器；`reaProviders`、`reaEngine`、`reaAuthorizer`、`reaTimeoutMs` 仍按原接口覆盖。`rea.provider.analyze` 仍为 L4 风险动作。
- **错误语义**：未授权 REA 分析返回带 `REA_AUTHORIZATION_REQUIRED` code 的明确失败；提供器能力未注册/不健康/无权限作用域分别失败，不伪造结果。

### 验证

- 真实 DSH `0.4.1-alpha.1` 插件冒烟新增验证：自动发现 `rea-workbench`，`forge_rea capabilities` 返回 `function-analysis` 可用，`forge_rea analyze` 经真实 DSH ToolsService 批处理调用 MCP 工具并返回结果。
- 当前桌面 DSH `0.4.1-alpha.1` 经插件管理器热重载后确认加载 v1.6.1：`forge_rea capabilities` 中六个提供器能力均为 `available=true`；实际 `runtime-analysis` → `list_frida_devices` 已到达 REA MCP，因本机未安装 `frida` 包返回 `capability_unavailable`（证明路由与错误传播生效，不代表 Frida 运行时结果已验收）。
- 新增 apply 自动提供器、动态 Agent 路由、工具选择、默认授权边界、按域健康检查和 `engines.dsh` 清单回归。
- 全量测试、Secret Scan、真实 DSH 冒烟与 GitHub Actions 于本版发布前重新执行。

## v1.6.0

本版完成 FORGE 2.0 剩余架构项在本地可验证范围内的收口：REA 能力矩阵、Knowledge/UI、Craft 自动构建接线与 11 阶段流水线、跨引擎 Artifact Contract、默认产物外置、统一 Adapter JSON Schema 执行面、进程内资源额度/项目写锁与 L0–L5 风险映射。

### 新增与完成

- **REA 12 域能力矩阵**
  - 新增 `ReaEngine`、`REA_CAPABILITY_MATRIX` 与 `forge_rea` 工具。本地覆盖 triage、static-analysis、version-compare、protocol-analysis（HAR 摘要）、license-analysis、evidence-report。
  - Function Analysis、Reference Analysis（Xrefs/Callers/Callees）、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis 明确为提供器能力，未注册健康提供器时 `REA_PROVIDER_REQUIRED` / `REA_PROVIDER_UNAVAILABLE`，不伪造结果。
  - `AnalysisProviders` 支持注册、注销、版本描述与异步健康检查；`forge_rea` 先过策略（本地 `rea.analyze` / 外部 `rea.provider.analyze`），外部路由还必须通过宿主 `reaAuthorizer`。
  - `apply(ctx, { reaProviders, reaAuthorizer, reaEngine, reaTimeoutMs })` 支持注入；`createDshReaProvider` 可把宿主 REA MCP 工具桥接为提供器。
- **Knowledge 与 UI**
  - SQLite schema 升到 v7：新增 `knowledge`、`knowledge_search` FTS5、`artifact_files`。
  - `KnowledgeBase` 支持 append-only、去重、同 kind supersedes revision、关系遍历、分层 retrieve 与可选向量 Provider 降级。
  - 新增 `forge_knowledge` 与 `forge_ui`；UI 是自包含、无脚本、CSP 限制、动态内容转义的离线只读 HTML 仪表盘。
- **Craft 自动构建与流水线**
  - `forge_plan` 支持可选 `craft: { mode, rules, requirements, plan, specText }`；`forge_run` 初始化 `ProjectWorkspace` / `BuildWorkspace`，在 build/check/review/deliver 前经宿主 `craftAuthorizer` 调用 `prepareCraft`、登记构建合同 artifact 并绑定 `buildContractHash`。模型不能通过计划注入授权。
  - `craft_run` 流水线对齐为 requirements → mode → study → capture → spec → plan → gates → build → check → review → deliver 共 11 阶段，仍只读依据盘上事实。
- **跨引擎 Artifact Contract**
  - 带输入绑定的任务输出 artifact 新增 `artifact_contract`（`forge.artifact.contract`）：生产器、subject、证据/规格/构建合同输入、输出/收集产物哈希、验证、可选 Craft 合同与可校验 `digest`。
  - `task.finished` 与任务状态记录 `artifactContractDigest`；Craft、REA 与外部 Adapter 共用同一结构；无输入绑定仍保持旧原始 JSON 输出。
- **统一 Adapter JSON Schema 执行面**
  - `ToolExecutor`、`createDshReaProvider`、Runtime `AdapterRegistry` 均支持可选 `inputSchema` / `outputSchema`，与旧 `validateInput` / `validateOutput` 钩子并存。
  - 输入不合规不执行，输出不合规不进入 verify；失败记为 `validation` 且不自动重试。
  - 无依赖校验器支持 JSON Schema 常用子集（type/enum/const/oneOf/anyOf、长度/正则、数值范围、数组、required/properties/additionalProperties）。
- **资源额度、工作区写锁与风险映射**
  - 新增 `ResourceScheduler`（全局/项目并发额度、FIFO 等待与取消）和 `WorkspaceWriteLocks`（项目 FIFO 互斥写锁），Runtime 与 `ForgeService` 已接线；`service.resources()` 可查看快照。
  - `apply` 支持 `maxConcurrentTasks` / `maxProjectTasks`；写阶段默认 build/edit/apply/fix/deliver/check。
  - `RISK_LEVELS` 显式映射 L0–L5；全部策略动作带 `riskLevel`，`decide({ maxRiskLevel })` 可设上限；REA 动作也登记。
- **产物默认外置**
  - ForgeService 默认将产物内容写入 `workspaceRoot/artifacts` 或 `<db 目录>/forge-data/artifacts`，SQLite `artifact_files` 只保存引用，读取时校验 SHA-256。
  - 直接构造 `ForgeStore` 且未传 `artifactDirectory` 时保留旧 BLOB 兼容路径。

### 迁移与兼容

- SQLite 从 v4/v5/v6 自动迁移到 v7；v7 数据库不被旧版认识，回滚应用前请先备份数据库并保留外置产物目录。
- 现有 `forge_*`、`forge_craft_*` 工具接口保持兼容；`forge_plan.craft` 为可选字段，普通计划不受影响。
- `ToolExecutor` / DSH REA 桥的旧检验钩子继续生效；新 Schema 校验为可选增强。

### 验证

- `npm run check`：**427/427** 测试通过（含 patch 校验、skills 检查、doctor、全量测试）。
- `secret-scan`：通过（自查，非第三方安全审计）。
- 真实 DSH 冒烟：`tests/real-dsh/smoke.mjs`、`tests/real-dsh/plugin-smoke.mjs` 通过（真实 DSH Agent + 本地模拟模型响应）。
- 新增回归覆盖：Knowledge/UI、REA 能力矩阵与提供器路由、Adapter Schema 执行面、Artifact Contract、资源额度/写锁、L0–L5、Schema 拒绝与审计、外部产物外置/哈希校验、v7 迁移。

### 明确边界

- 6 个 REA 深层能力需要宿主注册真实 Ghidra/JADX/Frida/REA MCP 提供器并逐项验收；本版不内置这些服务。
- 资源额度与写锁是**进程内**机制，不是跨进程锁或 OS 沙箱。
- UI 是离线只读 HTML；JSON Schema 是受支持子集；向量检索需宿主 embedding Provider。
- 真实模型长任务、真实 REA 外部服务、目标机器 Docker 与跨进程锁仍需单独验收，不能以本地测试代替。
