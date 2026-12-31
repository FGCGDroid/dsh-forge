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
