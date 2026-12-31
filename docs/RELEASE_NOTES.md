# 发布说明

## v1.5.0 — 2026-12-31

**按新版《FORGE 2.0 完整架构与重构实施方案》对齐：内置 Craft 引擎、G1–G5 门禁、审批持久化、项目工作区、Evidence 2.0 投影与分层检索。**

### 变更

- **内置 Craft 引擎**：`dsh-forge` 的 `apply()` 默认注册 13 个 `forge_craft_*` 工具（explore/checkpoint/run/requirements/spec/plan/edit/test/review/evidence/mode/gate/task），无需外部 Craft 插件即可使用；`builtinCraftTools: false` 可关闭。`describe()` 增加 `builtin_craft_tools`。
- **自包含 G1–G5 门禁**：新增 `src/engines/craft/gate.js` 与 `craft_gate`/`forge_craft_gate`。G1 模式与深层授权理由；G2 十节规格；G3 可追踪证据（坏行、悬空引用、只有推断均失败）；G4 净室源码类 capture、构建目录与只读目标目录重叠、深层授权；G5 checks 全部 matched（未知判定不算通过）。`craft_run` 收敛阶段自动计算门禁，缺失/失败均 blocked。
- **Craft 写路径收紧**：`craft_spec write` 要求模式已锁、经策略判定，拒绝 `../` 越界、符号链接、`craft.json`、`audit/` 与只读目标目录；`craft_gate` 加入 Craft 策略注册表。
- **审批持久化**：SQLite schema 升级至 **v5**，新增 `approvals` 表（仅存 nonce 哈希与作用域/时间），`saveApproval/consumeApproval` 事务原子消费；`ForgeService` 重启后未消费审批仍可用，跨连接/重放/过期均失败关闭。
- **项目工作区**：新增 `ProjectWorkspace`（`dsh-forge/workspace`）：创建 `projects/<id>/` 目录树与 `project.json`；`original/` 只读，拒绝越界/符号链接，写入使用临时文件+fsync+SHA-256 校验+原子改名。`ForgeService` 配置 `workspaceRoot` 时在 `forge_plan` 初始化项目目录。
- **Evidence 2.0**：`canonicalEvidence` 投影 `evidence_id / source_type / source_artifact_id / source_hash / evidence_type / claim_type / confidence / created_at / agent_run_id / relationships / verified`（缺失值保持 null，`verified` 只来自独立确认）；`EvidenceLedger.retrieve` 与 `forge_evidence action=retrieve` 按精确字段→标签→全文→关系图→可选向量 Provider 分层检索，未配置向量时明确降级。
- **适配器生命周期**：`AdapterRegistry.unregister` 与 `ForgeService.unregisterAdapter`，数据库已打开时记录注册/注销审计事件。
- **文档**：`FORGE_2_ACCEPTANCE.md` 按新版方案第 1–15 节逐项标注已实现/部分实现/缺口；ARCHITECTURE、ENGINE_MIGRATION、DURABLE_CORE、SECURITY_POLICY、USER_GUIDE、README 与 `cordis.patch.yml` 人设/工具说明同步。

### 验证

- `npm.cmd run check`：**410/410** 通过。
- `node tests/real-dsh/smoke.mjs`、`node tests/real-dsh/plugin-smoke.mjs`、`node scripts/secret-scan.mjs` 通过。
- GitHub Actions 覆盖 Windows/Ubuntu Node 22/24 与真实容器作业（发布后核对）。

### 升级说明

- 从 1.4.1 升级：安装 `dsh-forge-1.5.0.tgz` 并重新加载 bundle patch；SQLite 自动迁移到 schema v5（新增 approvals 表），旧数据保留。
- 新增 `forge_craft_*` 工具默认启用；如宿主已有同名生态或需要更少工具，可设置 `builtinCraftTools: false`。
- `workspaceRoot` 为可选配置；未配置时工作流仍只依赖 SQLite。项目工作区文件边界不等于 OS 沙箱。
- 尚未完成：完整 REA 能力矩阵（Function/Xref/Call Graph/Deep Coverage/Feature Trace/Runtime/Protocol）、Knowledge/UI、Craft Build 工作区与构建契约在 ForgeService 自动任务链的完整接线、默认产物外置。详见 `docs/FORGE_2_ACCEPTANCE.md`。

### 制品

- `dsh-forge-1.5.0.tgz`（SHA-256：`6bd8db780b9d5c7649aea96e750c9d31c5672a48105aa7795664d34f31946721`）与 `dsh-forge-1.5.0.tgz.sha256`。

## v1.4.1 — 2026-12-31

**补齐方案的可观测性与输出绑定：请求级 correlationId 贯穿全链路，Craft/任务输出 artifact 绑定输入证据版本与规格 revision。**

### 变更

- **请求关联全链路**：每个编排工具调用生成请求关联 ID。`forge_plan` 生成工作流 `correlationId` 并写入计划 artifact、任务状态、`workflow.created`、`tasks.added` 与 checkpoint；`forge_run` 为每次调用生成 `requestCorrelationId` 传给 Runtime execution，工作流关联沿用计划 ID；`forge_status`、`forge_report`、`forge_approve`、`forge_cancel`、`forge_evidence` 的响应带 `correlationId` 与 `requestCorrelationId`。
- **事件自动关联**：`ForgeStore.event` 在显式值缺失时从任务状态（`task_state.correlationId`）或最近的工作流记录回溯 `correlationId`，因此 `artifact.registered`、`task.verified`、任务领取/完成/阻塞/重试等事件无需逐处传参也能带同一关联 ID；证据 append/verify、Craft 导入、检查点创建/恢复均显式写入关联 ID。`createProject`、`putArtifact`、`checkpoint`、`restoreCheckpoint` 增加可选 `meta`。
- **输出绑定封装**：任务存在输入绑定时，输出 artifact 以 `{ schema_version, kind: 'forge.task.output', correlationId, inputs: { evidenceBindingDigest, specRef, planRevision }, output }` 封装；任务状态与 `task.finished` 事件保留 `inputs`。DSH 原生依赖读取会解开 `output`（`text` 仍作为内容）；无绑定的直接 Runtime 调用保持原始输出 JSON。
- **Craft 输出绑定**：Craft/证据门禁阶段的任务输出因此绑定输入证据摘要、规格引用与计划 revision；`forge_report` 的 JSON 和 Markdown 带工作流 `correlationId`。Craft 证据桥保持 revision、父级顺序与 `importRoots` 白名单。
- **测试**：新增/扩展集成与单元测试，覆盖工具入口关联链（计划、审批、运行、完成、状态、报告、事件）、Runtime execution 的 `correlationId / requestCorrelationId`、输出 artifact 封装、Craft 导入事件关联、DSH 依赖解析封装。

### 验证

- `npm.cmd run check`：**392/392** 通过。
- `node tests/real-dsh/smoke.mjs`、`node tests/real-dsh/plugin-smoke.mjs`、`node scripts/secret-scan.mjs` 通过。
- GitHub Actions 覆盖 Windows/Ubuntu Node 22/24 与真实容器作业。

### 升级说明

- 从 1.4.0 升级：安装 `dsh-forge-1.4.1.tgz` 并重新加载 bundle patch；SQLite schema 仍为 4，无数据迁移。旧计划没有 `correlationId`，其事件退回任务 ID/工作流 ID 关联；新计划启用请求关联。
- 外部消费任务输出 artifact 的代码若面对 `kind === 'forge.task.output'`，应读取 `output`；`inputs` 用于核验证据/规格绑定。旧的无绑定输出格式不变。

### 制品

- `dsh-forge-1.4.1.tgz`（SHA-256：`8feef3faa60dad046d26c4b1165a20b340ec18a3e5852f7a76001879a6e9d793`）与 `dsh-forge-1.4.1.tgz.sha256`。

## v1.4.0 — 2026-12-31

**完成 v1.3.0 后剩余的架构闭环：事件一致性、当前 checkpoint 恢复、任务预算字段、交付报告完整性、Craft 证据桥、Runtime 适配器生命周期和容器内容策略。**

### 事件与持久化

- 事件 payload 统一附带 `eventId / workflowId / taskId / fromState / toState / timestamp / actor / reason / correlationId`；多任务事件带 `taskIds`，任务事件通过与任务 state 关联的 workflowId 归属工作流。
- 任务领取持久化 `currentRunId / maxAttempts / leaseExpiresAt`；完成、失败、重试、恢复时清理租约元数据；结果写入前校验 executionId，迟到旧执行不能提交。
- 失败保存 `lastErrorClass`；`RETRY_WAIT` 保存 `nextRetryAt`；重规划、取消、暂停等事件带真实 from/to 状态与原因。
- 任务预算在计划/任务创建时持久化，领取时不会用较小运行配置覆盖既有预算；成功清理错误/不确定标记；`requeue` 对 `uncertain / recoveryBlocked / leaseExpired / cancelRequested` 任务必须显式 `confirmStopped:true`，禁止直接清标记重跑。
- checkpoint 快照增加 workflow revision、evidence revision/artifactHash/status 等引用；新增 `restoreCheckpoint`：仅在 checkpoint 仍为当前版本时修复未版本化的状态漂移，保留运行中任务的 live lease，拒绝陈旧 checkpoint 覆盖新结果，并校验缺失 artifact/evidence。
- ForgeService 在计划创建、运行 settled 落盘及每次非活动 status 恢复路径自动校验/修复最新 checkpoint；status 返回 `recovery.checkpoint` 状态（current/restored/stale/failed）。

### ForgeService / 报告 / Craft

- `forge_report` 增加 `failed`（失败/阻塞/超时/需重规划项及错误分类、blockedBy）、证据来源 `evidence.sources`（含 source、limitations、revision、artifactHash、visibility）和 Markdown 的 Verified / Unverified / Failed or blocked 小节。
- 证据账本/规格绑定读取失败不再被静默吞掉：报告带 `reportError` 与 limitations 标记，Markdown 输出证据来源与 limitations。
- 任务输出完成事件记录 `inputs`（evidenceBindingDigest / specRef / planRevision），把每次结果绑定到输入证据版本与计划 revision。
- 新模块 `dsh-forge/craft-bridge`：把 Craft `investigation/evidence.jsonl` 导入 SQLite 证据账本，保留来源/限制/派生关系；支持父子记录任意顺序、重复 id 跳过、坏行与缺失父证据显式报告。
- 同一 Craft id 内容变化时，桥接生成带 `supersedes` 的新 revision 而非静默跳过；`import-craft` 受 ForgeService `importRoots` 白名单约束（默认当前工作目录，越界返回 `IMPORT_ROOT_DENIED`）。
- `forge_evidence` 新增 `action=import-craft`（`root`），并保持 append/list/search/verify/revisions 全部可用。

### Runtime 生命周期与容器

- Runtime 执行前调用 Adapter `healthCheck`，只有明确 `available:true` 才继续，否则 fail-closed 并记录 `adapter_unavailable`；prepareTask/healthCheck/authorize/execute 全部受同一超时与取消信号约束，挂起健康检查不会卡死 worker。
- 支持 Adapter `collectArtifacts(executionId, context)`：额外产物与任务完成在同一个 SQLite 事务中登记，产物引用、独立验证和输入绑定随任务状态持久化；能力声明与实际实现不一致会 fail-closed；声明 `idempotency:false` 的 Adapter 不会被自动重试。
- `AdapterRegistry.shutdownAll` 支持逐 Adapter 审计回调，审计失败以 `auditError` 返回；`ForgeService.shutdown` 对数据库内所有项目写清理事件，不再只依赖内存中的 workflow 列表。
- 容器授权在工作区扫描前和输出目录准备后各验证一次（第二次包含 outputDirectory 与 argvHash），拒绝时不创建容器并清理输出目录。
- 容器产物增加默认内容策略（文本类声明文件含 NUL 字节即拒绝）与可选 `validateArtifactContent` 宿主钩子；保留类型/大小/数量/哈希校验与清理审计。
- 容器校验后的产物内容在清理输出目录前缓存，通过 `collectArtifacts(executionId)` 一次性交给 Runtime 的 DurableStore 登记，报告可引用其 hash。
- 容器新增 `describeCapabilities()` 与 `cancelSupported:false`；真实容器 smoke 增加 `/work` 只读写入失败断言。

### 验证

- `npm.cmd run check`：**391/391** 通过。
- `node scripts/secret-scan.mjs`：通过。
- 真实 DSH 宿主冒烟（固定版本、本地模拟模型响应）与 GitHub Actions 五作业（Windows/Ubuntu Node 22/24、真实容器隔离）在发布前复验。

### 仍未完成（诚实边界）

- 不提供完整历史事件重放或自动历史 checkpoint 回滚；当前恢复语义是“当前 checkpoint 一致性修复 + 事件审计”，历史恢复需后续事件版本/投影协议。
- 容器 Adapter 仍是显式接入的独立接口，不由 ForgeService 默认注册；没有低权限 Docker 代理服务，宿主进程仍持有 Docker 控制面权限。
- 真实外部模型、外部 REA 服务和目标机器 Docker 配置需单独验收；当前验证使用固定版本宿主/模拟模型与 CI 容器环境。

### 升级说明

- 从 1.3.0 升级：安装 `dsh-forge-1.4.0.tgz` 并重新加载 bundle patch；SQLite schema 仍为 4，无数据迁移。使用 `forge_evidence import-craft` 时如项目根不在当前工作目录，需通过 `apply(ctx, { importRoots: [...] })` 显式授权。
- `forge-readonly`/`preset-forge-readonly` 保持不变；重新加载后确认 `forge_evidence` 的 `import-craft` 动作与只读预设已刷新。
- 旧审批不跨进程持久化，升级后需重新签发；旧工作流与新事件字段兼容读取。

### 制品

- `dsh-forge-1.4.0.tgz`（SHA-256：`245e50a1262247a755d5b69e986ac9f9e3a5295d4ada768b2c3b68c3fe19eac7`）与 `dsh-forge-1.4.0.tgz.sha256`。

## v1.3.0 — 2026-12-31

**完成 P1-A / P1-B / P1-C 与 P2-A / P2-B 的架构修复：任务不再假成功，失败可传播，取消/超时/审批/证据门禁都有持久化语义。**

### P1-A：失败传播、15 态与重规划

- 任务状态由 10 态扩展到 15 态，新增 `BLOCKED / CANCEL_REQUESTED / TIMED_OUT / RETRY_WAIT / NEEDS_REPLAN`；枚举与迁移表同步更新。
- 上游失败/阻塞沿 DAG 传递，下游转 `BLOCKED` 并记录 `blockedBy`；独立分支继续运行；上游恢复或重规划后解除阻塞。
- 工作流终态按真实任务状态计算，不再因仍有阻塞/待处理任务而谎报 `completed`。
- `forge_plan` 支持 `requiredEvidence`、`specRef`、`replanOf`、`replanReason`；重规划生成新 plan revision / 新 workflow，旧计划与失败记录保留。

### P1-B：Adapter 生命周期

- 每次领取生成 executionId / leaseId / fencingToken / idempotencyKey / correlationId，并传入 Adapter 执行与验证上下文；只有当前租约可提交结果。
- 取消请求不再直接等于失败：先 `CANCEL_REQUESTED` 并调用 `adapter.cancel`，只有确认终止才进入 `CANCELLED`，未确认则为 `PAUSED + uncertain`。
- 超时进入 `TIMED_OUT`，取消确认结果落盘，禁止自动重试。
- 验证失败 / 证据不足 / 规格 stale 进入 `NEEDS_REPLAN` 或明确失败；结构化 verify 与非重试错误分类生效。
- 支持 `independentVerify` 宿主钩子，独立验证结论与任务完成在同一事务内记录。
- 重试支持 `RETRY_WAIT`、`nextRetryAt`、默认指数退避与抖动；自动重试需要新的审批（旧审批一次性消费）。

### P1-C：证据闭环

- `Evidence` schema 增加 kind/source_ref/collected_at/scope/related_task_ids/expires_at/supersedes/revision/content_hash 等可选字段；账本支持 revisions/snapshot/trustLevel，验证必须独立于证据生产者。
- 新模块 `src/evidence/needs.js`：证据需求校验、需求评估、证据版本绑定与保守漂移检测（绑定证据 revision/hash 变化、缺失或过期才 stale；无关新证据列为 unrelatedNew）。
- 新增 `forge_evidence` 工具（append/list/search/verify/revisions）；`forge_plan` 持久化证据绑定；受门禁阶段（spec/build/check/review/deliver）在 adapter 执行前检查证据需求与规格绑定。
- `forge_report` 增加证据/可信等级、规格绑定漂移、已验证/未验证任务与残余风险。

### P2-A：恢复与一致性

- `recoverExpired()` 不再把租约过期任务直接放回队列，而是 `BLOCKED + uncertain + recoveryBlocked`；旧 token 无法提交，须显式 `requeue`。
- checkpoint 快照包含 dbVersion、revision、eventSeq、任务/依赖/artifact/evidence 引用；新增 `verifyCheckpoint` CAS，陈旧 checkpoint 被拒绝。
- 任务状态、依赖协调、结果登记、事件与验证记录在对应事务内提交。

### P2-B：安全与容器加固

- 审批增加随机 nonce，校验缺少 nonce 即拒绝；`ForgeService` 匹配后消费一次，审批 scope 增加任务内容摘要 `taskHash`。
- 模型面旧 `forge` 工具的 `policy kind=grant` 被拒绝（`POLICY_HOST_ONLY`）；审批只能由受信宿主或经 DSH 用户确认的 `forge_approve` 签发。
- 路径边界在目标不存在时解析最近已存在祖先，阻止父级符号链接逃逸。
- 规划/审查/证据分析角色默认强制只读 `forge-readonly` 预设（只读文件/搜索/任务清单，不含 shell/写入/网络）；缺失只读预设或不支持 agentPreset 时 fail-closed。
- DSH 子智能体依赖结果包入 `UNTRUSTED_DATA` 边界并声明不作为指令。
- 容器适配器：`/work` 只读，专用 `/out` 可写挂载；产物由宿主重新枚举校验路径、大小、总量、数量、类型与 SHA-256，不信任容器自报清单；成功才导出；容器/临时输出清理结果可审计，清理失败会报错。

### 验证

- `npm.cmd run check`：**381/381** 通过（含真实 SQLite 集成、状态机、失败传播、取消确认、超时、退避、证据 revision/门禁/绑定、审批 nonce/一次性、容器导出校验）。
- `node tests/real-dsh/smoke.mjs`、`node tests/real-dsh/plugin-smoke.mjs`：通过（固定版本真实 DSH 宿主与本地模拟模型响应）。
- `node scripts/secret-scan.mjs`：通过。
- 发布环境未重新运行真实 Docker 容器 smoke；容器加固的模拟调用与宿主侧校验已由测试覆盖，目标机器 Docker 验收仍需单独执行。

### 仍未完成（诚实边界）

- 未实现完整事件重放或自动 checkpoint 回滚；当前是持久化状态加事件审计，恢复需可信宿主显式确认。
- 容器适配器仍是可显式接入的独立接口，不由 `ForgeService` 默认注册；外部模型/REA 服务与目标环境 Docker 未在本次发布中实测。
- 角色只读预设通过 DSH `agentPreset` 强制；升级后需重新应用本包 patch 才能获得 `forge-readonly` 预设。

### 升级说明

- 从 1.2.0 升级：安装 `dsh-forge-1.3.0.tgz` 并重新应用/加载 bundle patch；已有 SQLite（schema 版本 4）无需迁移，工作流数据不丢失。
- 旧工作流可继续读取；新增的重规划、证据门禁、独立验证和 `forge_evidence` 为增量能力。旧 `forge` 工具动作保持，只有 `policy kind=grant` 被明确拒绝。
- 旧的进程内审批不持久化且升级后需重新通过 `forge_approve` 签发。

### 制品

- `dsh-forge-1.3.0.tgz`（SHA-256：`de440709be4e9c2c464c9146955d08c4a66dec1b847aa0e2e78156d813e6467c`）与 `dsh-forge-1.3.0.tgz.sha256`。

## v1.2.0 — 2026-12-31

**工作流默认改由 DSH 原生托管子智能体执行，不再要求先注册外部 Adapter 或启动外部应用。**

### 主要变更

- 新增 `dsh-forge/dsh-native`（`src/orchestration/dsh-native.js`）：
  - 通过 DSH `ctx.subagents.startActivation` 在当前调用 `forge_run` 的 Agent 下启动托管子智能体；
  - 子智能体沿用当前 DSH 预设、可用工具与父模型路由；
  - 任务提示包含 `stage / role / constraints / acceptance`，并带入直接依赖的成功结果（总预算有界，超长截断）；
  - 只有 `stopReason=completed` 且返回非空文本才判定成功，输出统一截断到 512 KiB；
  - 取消时调用托管激活的 `dispose()`，失败/中止均写入 Runtime 的真实任务状态。
- `apply()` 在宿主提供 `ctx.subagents` 时自动注册 `dsh-native`；`forge_run` 传入当前 DSH Agent 作为父 Agent。
  - 默认选择顺序：宿主按 `role` 注册的外部 Adapter 优先 → `dsh-native` → 报告未注册 Adapter。
  - 没有父 Agent 调用原生执行时返回 `DSH_AGENT_REQUIRED`，不启动任务。
  - 可用 `apply(ctx, { native: false })` 禁用原生执行；`nativeProvider` / `native.providerName` 可指定 provider（默认 `spawn`）。
- Runtime 向 Adapter 提供补全后的任务对象（`stage`、`role`、计划标题、依赖），并传入工作流上下文与依赖结果读取器；外部 Adapter 保持兼容。
- DSH 无 `subagents` 服务时保留外部 Adapter 路径，不会假装任务已执行；审批仍由 `forge_approve` 经 DSH 宿主用户确认，执行仍需绑定 `project / taskId / adapterName / attempt` 的限时审批。
- 同步更新根 README、架构、持久化核心、用户指南、预设人设、发布门禁与验收记录。

### 兼容性与验证

- `npm.cmd run check`：**364/364** 通过（新增 DSH 原生执行器单元测试与 ForgeService 原生调度集成测试）。
- 真实 DSH 0.4.0-rc.2 固定依赖：`tests/real-dsh/smoke.mjs`、`tests/real-dsh/plugin-smoke.mjs` 通过。
- 安装中的真实 DSH 0.4.1-alpha.1：使用其真实 `SubagentRuntime`、`spawn` provider 与 AgentLoop（测试模型响应）跑通 REA 工作流，**5/5 任务由 DSH 托管子智能体完成**，未注册任何外部 Adapter。
- 当前 DSH 插件页已热重载，v1.2.0 组件运行中；真实 GUI 的 `forge_run` 仍需用户确认审批卡后执行。
- `scripts/secret-scan.mjs`：通过。

### 仍未完成（P1/P2 后续阶段，不包含在本版本）

- P1-A：完整失败传播、`BLOCKED` / `NEEDS_REPLAN`、工作流终态判定；失败后下游可能停在 READY/PENDING。
- P1-B：Adapter 取消确认、租约 fencing、幂等重试；当前取消仍会落到 `PAUSED`。
- P1-C 证据驱动闭环、P2-A 恢复加固、P2-B 安全/容器加固。
- 插件不内置 Ghidra/JADX/Frida/Playwright 等外部应用适配器（仍为 `not-implemented` 声明）；外部 Adapter 由可信宿主按 `role` 注册。
- 子智能体可用工具来自当前 DSH 预设；若预设包含 shell / CUA 等工具，子智能体仍可能使用它们。尚未增加专用 worker 预设的硬工具白名单。

### 升级说明

- 从 1.1.0 升级：安装本包并重新加载插件即可；DSH 0.4.1-alpha.1 上已验证插件页停用/启用热重载。
- 在提供 `subagents` 服务的 DSH 上默认使用 DSH 原生调度；在较旧 DSH（如 0.4.0-rc.1/rc.2）上保留外部 Adapter 路径。
- 旧 `forge` 工具的动作、参数与输出保持兼容；工作流数据继续位于 `$DSH_HOME/forge/forge.db`，无 schema 迁移。

### 制品

- 见 Release 附件 `dsh-forge-1.2.0.tgz` 与 `dsh-forge-1.2.0.tgz.sha256`（下载后可用 `Get-FileHash -Algorithm SHA256` 或 `sha256sum -c` 校验）。

## v1.1.0 — 2026-12-31

**按《DSH Forge 架构修复与执行闭环重构方案》完成 P0-A 与 P0-B，并用真实 DSH 0.4.0-rc.1 / rc.2 验证宿主入口。**

### P0-A：计划校验与 Hybrid DAG

- 新增 `dsh-forge/plan-validator`（也可从 `dsh-forge/planner` 导入）：`validatePlan(plan)` 返回 `{ valid, errors, topologicalOrder? }`。
- 覆盖 `DUPLICATE_TASK_ID`、`MISSING_DEPENDENCY`、`SELF_DEPENDENCY`、`CYCLE_DETECTED`、`INVALID_STAGE`、`UNREACHABLE_TASK`；结构性输入错误另有 `INVALID_PLAN` / `INVALID_TASK`。
- `planGoal()` 与 `submitPlan()` 在返回/持久化前强制校验；无效计划抛 `PlanValidationError`（携带 `.errors`），不写入任务或计划产物。
- 确认并固定现有 Hybrid 语义：包含独立 `review` 阶段（角色 `reviewer`），`deliver` 依赖真实存在的 `check` 与 `review`；REA、Craft、Hybrid 三模式均有 `Planner → validatePlan → submitPlan` 集成测试，以及 deliver 前置任务成功后才会被 Runtime 领取的顺序测试。

### P0-B：DSH 宿主入口接入统一 Runtime

- 新增插件级 `ForgeService` 单例（`dsh-forge/forge-service`，也由 `index.js` 导出），统一持有 `ForgeStore`、`AdapterRegistry`、Runtime 配置、审批和工作流生命周期；插件加载不打开数据库、不自动执行任务。
- 新增 6 个 DSH 工具（旧 `forge` 契约工具保持兼容）：
  - `forge_plan`：`goal + mode + constraints + acceptance` → `planGoal → validatePlan → submitPlan`；返回 `workflowId / planId / planHash / taskCount / status:planned`。
  - `forge_run`：启动 `runReadyTasks`，由宿主注册的 Adapter 执行并验证；立即返回 `running`，不阻塞等待长任务。
  - `forge_status`：按 `workflowId` / `planId` 查询同一 SQLite 的真实任务状态、计数、active / cancelRequested。
  - `forge_approve`：签发绑定 `project + taskId + adapterName + attempt` 与 TTL 的 `adapter.execute` 审批（不返回令牌）；DSH `tools/pre-execute` 上以 `ask` 要求宿主用户确认后才执行。
  - `forge_cancel`：向活动 Runtime 发出 AbortSignal，返回 `cancel_requested` 且 `terminated:false`；不伪称已终止，实际状态由 `forge_status` 读取。
  - `forge_report`：输出工作流编排报告（任务状态、计数与限制），不替代独立验证、证据台账校验或产物审计。
- 工作流元数据通过现有 `events` 表的 `workflow.created` 事件追加，计划 JSON 作为 artifact 持久化；无 schema 迁移。默认数据库 `$DSH_HOME/forge/forge.db`（可用 `DSH_FORGE_DB` 或 `apply(ctx, { dbPath })` 覆盖），首次工作流调用时才打开。
- `shutdown()` 停止领取新任务、向活动执行发取消请求、等待 Promise 落盘后关闭自有数据库；重载同一数据库后可读取旧工作流状态，关闭后的调用返回 `SERVICE_CLOSED`。
- 预设人设与文档已补充编排工具用法、权限边界与剩余限制。

### 真实宿主验证

- 通过真实 DSH 0.4.0-rc.1 的 `cordis` / `dsh-tools` / `dsh-scope`：插件注册 7 个工具（旧 `forge` + 6 个编排工具），`tools/pre-execute` 的 `forge_approve` 审批 ask 到达宿主审批桩，经真实 ToolsService 完成 `forge_plan → forge_approve → forge_run → forge_status → forge_report → forge_cancel`；Adapter 按拓扑顺序执行并验证，最终状态 `completed`。
- 使用仓库固定依赖 `0.4.0-rc.2` 的 `tests/real-dsh/smoke.mjs` 与 `tests/real-dsh/plugin-smoke.mjs` 均通过。
- 在真实 DSH GUI 当前会话中通过插件页“停用 → 启用”热重载后，实调 `forge_plan`、`forge_status`、`forge_report`、`forge_cancel`，并核对默认 Forge SQLite 中项目、5 个任务、工作流事件与计划 artifact。

### 验证

- `npm.cmd run check`：**358/358** 通过（含 P0-A 11 项、P0-B 新增编排/入口测试）。
- 真实 DSH `tests/real-dsh/smoke.mjs`、`tests/real-dsh/plugin-smoke.mjs`：通过。

### 仍未完成（P1/P2 后续阶段，不包含在本版本）

- P1-A：完整失败传播、`BLOCKED` / `NEEDS_REPLAN`、工作流终态判定；当前失败后下游可能停在 READY/PENDING。
- P1-B：Adapter 取消确认、租约 fencing、幂等重试；当前 `forge_cancel` 只发 AbortSignal，Runtime 会把活动中止任务置为 `PAUSED`。
- P1-C 证据驱动闭环、P2-A 恢复加固、P2-B 安全/容器加固。
- 插件不内置外部适配器（Ghidra/JADX/Frida/Playwright 等仍为 not-implemented 声明）；真实执行需宿主先通过 `dshForge.registerAdapter()` 注册可信 Adapter。审批保存在进程内，重载后需重新审批。

### 升级说明

- 从 1.0.3 升级：安装本包并重新加载插件即可；DSH 0.4.0-rc.1 上已验证通过插件页停用/启用热重载（无需重启），其他版本或缓存未刷新时请完整重启 DSH。
- 旧 `forge` 工具的动作、参数与输出保持兼容；新工具为增量注册。数据库文件为新路径，不复用旧进程内任务状态。

### 制品

- 见 Release 附件 `dsh-forge-1.1.0.tgz` 与 `dsh-forge-1.1.0.tgz.sha256`（下载后可用 `Get-FileHash -Algorithm SHA256` 或 `sha256sum -c` 校验）。

## v1.0.3 — 2026-12-10

**修掉 CLI 经 junction 调用时静默不执行的问题。**

### 根因

```js
// 1.0.2
if (resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) main()
```

DSH 用 **junction** 把包链进 profile。此时 `process.argv[1]` 是
`…\profiles\desktop\node_modules\dsh-forge\src\cli\index.mjs`（链接路径），
而 `import.meta.url` 已解析成真实路径 `…\dsh-forge\dsh-forge\src\cli\index.mjs`。
两者 `resolve` 后仍不相等 → `main()` 从未被调用 → **CLI 什么都不输出、退出码 0**，
看起来像"命令没反应"，实际是入口判断失效。

### 修复

两侧都过 `realpathSync` 再比较，并抽成可测函数 `isDirectInvocation()`。

### 防回归

`tests/unit/cli-entry.test.mjs`（4 项）：
- 真实路径 → true
- 被 import → false
- argv[1] 为空 → false 且不抛错
- **建一个 junction 指向包根，经链接路径调用 → 必须仍判定为直接执行**

创建不了 junction 时该用例 `skip` 并说明原因，不冒充通过。

### 制品

见附件 `dsh-forge-1.0.3.tgz` 与 `.sha256`。

## v1.0.2 — 2026-12-10

**修掉一个致命缺陷：预设能显示，但 `forge` 工具从未注册。**

### 根因

`cordis.patch.yml` 只插了**预设行**，没有插**挂载本包 Host 插件**的行：

```yaml
# 错误（1.0.0 / 1.0.1）
- insert:
    - id: preset-forge
      name: '@deepseek-ai/dsh-agent-preset'   # 只插了预设
```

预设行由 `dsh-agent-preset` 消费，所以模式列表里能看到「深锻·合集」；
但本包的 `index.js` 从未被加载，`ctx.tools.register('forge')` 也从未执行。
对照 `dsh-craft-anything-mode` 的 patch，它在同一 `insert` 里还有第二行
`- id: craft-gate / name: 'dsh-craft-anything-mode'`——那才是挂载自己的行。

### 修复

```yaml
- insert:
    - id: preset-forge
      name: '@deepseek-ai/dsh-agent-preset'
    - id: dsh-forge-host
      name: 'dsh-forge'        # 挂载自己，注册 forge 工具与 dshForge 服务
```

### 防回归

- `scripts/validate-patch.mjs` 现在要求 `insert` **恰好两行**，并检查 `dsh-forge-host` 存在且 `name` 正确
- 新增 `tests/integration/apply.test.mjs`：用 ctx 桩调用 `apply()`，断言
  「注册了 `forge` 工具」「提供了 `dshForge` 服务」「注册包在 `ctx.effect` 里」「注册的工具真能执行」
- 测试数 95（原 90 + 5）

### 制品

见附件 `dsh-forge-1.0.2.tgz` 与 `.sha256`。

## v1.0.1 — 2026-12-10

修一个真实的挂载风险，并统一 Node 版本声明。

### 修复

- **预设里的两条 `!!js` 表达式不再依赖 Node 22.3+**
  之前它们在 `try` 之外直接调用 `process.getBuiltinModule`（Node 22.3 起才有）。
  若 DSH 宿主运行时低于该版本，表达式会抛错，而**任何一行 `!!js` 抛错都会让整个预设挂载失败**（模式从列表消失）。
  现在改为：有 `process.getBuiltinModule` 就用它，否则用 `require`，两者都没有则回退 `dshHomePath('skills')`，
  全程包在 `try/catch` 内。`scripts/check-skill-dirs.mjs` 增加第三种场景（模拟老 Node）实测通过。

### 变更

- `engines.node` → `>=22`（测试使用 `--test-isolation=none`，该参数 22.8 起提供）
- `doctor` 阈值同步为 22，提示里写明原因
- `docs/CONTRIBUTING.md` → `>= 22.8`
- `.github/workflows/ci.yml` → `node-version: '22'`

### 制品

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dsh-forge-1.0.1.tgz` | 见附件 | 见 `dsh-forge-1.0.1.tgz.sha256` |

## v1.0.0 — 2026-12-10

第一个可分发版本。合集层（预设 + Shared Core + Security Core）完整；两个产品由各自仓库提供。

### 制品

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dsh-forge-1.0.0.tgz` | 54.7 KB（解包 160.3 KB，52 个文件） | `df5de07e20eeeac1761db60d910869dc3efc13c056e532d569a7415f5332c391` |

**没有编译步骤**：ESM 源码直接运行，`npm pack` 只是按 `package.json` 的 `files` 收集文件。
包里不含 `tests/`、`vendor/`、`node_modules/`。

### 内容

- `cordis.patch.yml` — 预设 `forge`「深锻·合集」，16 行，不复制两个产品的行
- `index.js` + `src/` — 20 个模块：契约、状态机、策略、审批、审计、路径、配额、超时、不可信内容、日志、错误、报告、CLI、适配器注册表
- `schemas/` — 8 份 JSON Schema（Project / Task / Run / Evidence / Artifact / Report / PolicyDecision / AdapterManifest）
- `docs/` — 9 份交付物（审计、威胁模型、架构、安全策略、适配器 SDK、测试计划、发布门禁、用户指南、贡献指南）
- `examples/` — 最小示例（`run-demo.mjs`，不装 DSH 可跑）
- `scripts/` — 拉取产品、校验预设、校验技能目录、密钥自查、渲染演示图

### 安装

```bash
# 方式一：从发布包（本页附件）
pnpm add file:C:/path/to/dsh-forge-1.0.0.tgz

# 方式二：从源码目录
pnpm add link:C:/Users/86186/dsh-forge/dsh-forge
```

装完重启 DSH，新建会话时选择 **深锻·合集**。

### 校验

```bash
# 哈希（Windows）
Get-FileHash .\dsh-forge-1.0.0.tgz -Algorithm SHA256
# 期望：DF5DE07E…32C391
```

源码侧自检（不含在发布包内）：

```bash
node scripts/validate-patch.mjs   # 预设 16 行、未复制产品行
node scripts/check-skill-dirs.mjs # 三个 !!js 表达式零抛错
node src/cli/index.mjs doctor     # 环境与适配器状态
node --test --tests=...           # 90 项测试
```

### 已知限制

| 项 | 状态 |
|---|---|
| 沙箱 / 进程隔离 | ❌ 不存在（靠宿主/OS/容器） |
| 适配器执行（jadx/ghidra/adb/frida/playwright） | ❌ 全部 `not-implemented` |
| 持久化 | ❌ 任务状态随进程消失 |
| 报告格式 | JSON / Markdown（HTML/SARIF 明确不支持） |
| 平台 | ✅ Windows 11 x64 实测；Ubuntu / macOS 未验证 |
| 与真实 DSH 会话联调 | ⬜ 待重启验证 |

### 回滚

```bash
pnpm remove dsh-forge
```

回滚不删除任何审计数据（本插件不写工程目录）。

### 升级

包版本 `1.0.0`；下一个版本按 `docs/RELEASE_CHECKLIST.md` 的门禁走。
破坏性变更会升主版本，并在本文件记录迁移方式。
