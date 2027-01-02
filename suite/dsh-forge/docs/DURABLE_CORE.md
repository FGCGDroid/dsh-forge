# 持久化与调度原型

本模块是供调用方显式接入的本地核心。现有 DSH 预设和 `forge` 工具的行为保持不变。兼容性测试使用真实 DSH Agent 0.4.0-rc.2 和本地模拟模型响应，尚未验证外部模型服务。

## 接口

`dsh-forge/durable-store` 导出 `ForgeStore`，使用 Node.js 内置 SQLite（需要 Node.js 22.13 或更新版本）。调用方负责选择受控数据库路径并在结束时关闭连接。

```js
import { ForgeStore } from 'dsh-forge/durable-store'

const store = new ForgeStore('forge.db')
try {
  const project = store.createProject('示例')
  store.addTasks(project, [
    { id: 'study', title: '研究' },
    { id: 'build', title: '实现', dependencies: ['study'] },
  ])
  const checkpoint = store.checkpoint(project)
  console.log(store.loadCheckpoint(project, checkpoint.id))
} finally {
  store.close()
}
```

任务 ID 在数据库内全局唯一。依赖批次会验证环路和项目范围。计划/任务创建时持久化 `maxAttempts`，领取任务时生成租约并保存 `maxAttempts / leaseExpiresAt / currentRunId`（不会用较小运行配置覆盖既有预算），只有有效租约和匹配的 executionId 才能完成任务；迟到旧 Worker 的结果被拒绝。进程中断后 `recoverExpired(project)` 把租约过期任务置为 `BLOCKED` 且标记 `uncertain / recoveryBlocked`；不会自动重试可能有副作用的工作。不确定任务（`uncertain / recoveryBlocked / leaseExpired / cancelRequested`）必须由宿主显式 `requeue(project, id, maxAttempts, { confirmStopped: true })` 确认底层已停止，否则拒绝。上游失败/阻塞沿 DAG 传播并记录 `blockedBy`，上游恢复后解除阻塞。失败保存 `lastErrorClass`，成功清理错误字段；重试可写入 `RETRY_WAIT` 与 `nextRetryAt`，到点后领取时才转为 READY；声明 `idempotency:false` 的 Adapter 即使配置了重试也不会自动重复执行。检查点保存任务、依赖、artifact、evidence revision/artifactHash、workflow revision、数据库版本、事件 revision 与时间；`verifyCheckpoint` 做 compare-and-swap，`restoreCheckpoint` 只在 checkpoint 仍为当前版本时修复未版本化的状态漂移（运行中任务保留 live lease，陈旧 checkpoint 永不覆盖新结果），不提供历史回滚或完整事件重放。ForgeService 在计划创建、运行落盘和每次非活动 status 恢复路径自动校验/修复最新 checkpoint。

事件在原有 payload 基础上附带 `eventId / workflowId / taskId / fromState / toState / timestamp / actor / reason / correlationId`（多任务事件另有 `taskIds`）；任务事件从任务 state 中的 workflowId 关联工作流。`correlationId` 优先取显式调用值，其次从任务状态或工作流记录回溯，因此同一工作流的计划、任务、产物、证据、检查点事件共享关联 ID。状态更新与事件仍在同一事务写入，事件没有修改或删除 API。`forge_plan` 为每次请求生成工作流关联 ID 并写入计划、任务状态与 `workflow.created`；`forge_run` 另生成 `requestCorrelationId` 传给 execution 并在响应中返回；`forge_evidence` 的 append/verify/import-craft 事件同样携带请求关联。

`dsh-forge/runtime` 导出 `AdapterRegistry`、`runReadyTasks`、`approvalTaskDigest` 和 `createPolicyAuthorizer`。调用方注册可信的 `execute` 和 `verify` 函数，提供 `selectAdapter` 和 `authorize`。授权缺失或不通过时不会执行。`createPolicyAuthorizer` 可从调用方提供的可信审批存储查找审批，审批范围绑定项目、任务内容摘要（含 acceptance、planRevision、specRef、evidenceBindingDigest）、适配器和尝试次数，并消费一次性 nonce。每次执行得到稳定 executionId / leaseId / fencingToken / idempotencyKey / correlationId，并携带本次调用的 `requestCorrelationId`；只有当前租约与 executionId 能提交结果。准备、健康检查、授权和执行都受同一超时/取消信号约束；`healthCheck` 只有明确 `available:true` 才继续，否则 fail-closed。Adapter 可选 `inputSchema`/`outputSchema`（JSON Schema 子集）或旧 `validateInput`/`validateOutput` 钩子：输入在授权/执行前校验，输出在 verify 前校验，失败记为 `validation` 且不自动重试。可选 `independentVerify` 在 adapter.verify 之后由宿主执行独立验证；可选 `collectArtifacts(executionId, context)` 的额外产物在完成任务事务内登记；这些记录都随任务结果保留。`AdapterRegistry.shutdownAll` 支持超时、能力声明校验与逐 Adapter 审计回调，审计失败记录在报告的 `auditError`。`runReadyTasks` 还接受可选的 `ResourceScheduler`、`WorkspaceWriteLocks` 与 `writeStages`：先取得全局/项目并发额度，写阶段再按项目串行，均受任务超时/取消信号约束，并在 finally 中释放。

`dsh-forge/planner` 生成 REA、Craft 或 Hybrid 阶段计划（Hybrid 含独立的 `review` 阶段，`deliver` 依赖真实存在的 `check` 与 `review`）。`dsh-forge/plan-validator`（也可从 `dsh-forge/planner` 导入）导出 `validatePlan(plan)`，返回 `{ valid, errors, topologicalOrder? }`；错误码覆盖 `DUPLICATE_TASK_ID`、`MISSING_DEPENDENCY`、`SELF_DEPENDENCY`、`CYCLE_DETECTED`、`INVALID_STAGE`、`UNREACHABLE_TASK`（结构错误另有 `INVALID_PLAN` / `INVALID_TASK`）。`planGoal` 与 `submitPlan` 都会在返回/持久化前执行校验；无效计划抛出 `PlanValidationError`（`.errors` 为结构化错误数组），且不会写入任务或计划产物。`dsh-forge/dsh-workflow` 的 `runDshPlan` 使用宿主的 `agents.create`、`followup`、`whenIdle` 和 `dispose`。调用方必须提供角色权限配置、输入筛选、结果采集、验证和授权函数。输入筛选函数接收直接依赖的产物，由可信宿主决定哪些内容可以交给下一阶段。宿主 API 参考 [DSH Agent 文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent/README.md)。

## ForgeService 与 DSH 工具入口（P0-B）

`dsh-forge/forge-service`（也由 `index.js` 导出）提供 `ForgeService`。插件 `apply()` 为每次插件加载创建一个 `ForgeService` 实例并通过 `dshForge` 服务暴露；旧的 `forge` 契约工具保留，编排工具共 7 个，另有辅助工具 `forge_knowledge / forge_ui / forge_rea` 与默认启用的 13 个 `forge_craft_*` 内置 Craft 工具：

| 工具 | 作用 | 关键语义 |
|---|---|---|
| `forge_plan` | `goal + mode + constraints + acceptance`（可选 `requiredEvidence / specRef / replanOf`）→ `planGoal → validatePlan → submitPlan` | 返回 `workflowId / planId / planHash / taskCount / revision / evidenceBindingDigest / status:planned`；只持久化计划，不执行任务，不覆盖旧 revision |
| `forge_run` | 启动统一 Runtime（`runReadyTasks`） | 只领取属于本计划的 READY 任务；默认由 DSH 原生执行器 `dsh-native` 启动当前父 Agent 下的托管子智能体，沿用当前 DSH 预设/工具/模型；立即返回 `running`，不阻塞工具调用 |
| `forge_status` | 按 `workflowId` / `planId` 查询 | 读取同一 SQLite 中的真实任务状态、计数与 `active / cancelRequested`；不据计划存在而谎报完成 |
| `forge_approve` | 签发 `adapter.execute` 审批 | 绑定 `project + taskId + taskHash + adapterName + attempt` 与 TTL（默认 5 分钟，最大 24 小时）；不返回令牌；DSH 以 `ask` 要求用户确认；审批写入 SQLite `approvals`（仅 nonce 哈希），执行时事务原子消费，重启与多连接不可重放，过期拒绝 |
| `forge_cancel` | 请求取消活动执行 | 触发 AbortSignal 并调用 adapter.cancel；仅在 adapter 明确确认后进 CANCELLED，未确认则 PAUSED + uncertain；最终状态查询 `forge_status` |
| `forge_report` | 生成编排报告 | 任务状态/计数、证据与可信等级、规格绑定漂移、已验证/未验证项与残余风险；不替代独立验证、证据台账校验或产物审计 |
| `forge_evidence` | 证据账本操作 | append（可 supersedes）/list/search/retrieve/revisions/verify/import-craft；retrieve 按精确字段→标签→全文→关系图→可选向量分层；import-craft 受 `importRoots` 路径白名单约束，同 id 内容变化写新 revision；缺失证据会触发 EVIDENCE_INSUFFICIENT，绑定证据变化或过期会触发 SPEC_STALE |
| `forge_knowledge` | 知识库操作 | append/get/list/search/retrieve/revisions；append-only、同 kind supersedes 生成 revision、关系遍历、可选向量 Provider 降级 |
| `forge_ui` | 离线仪表盘 | render 返回无脚本、CSP 限制、动态内容转义的只读 HTML；不写文件、不启动服务 |
| `forge_rea` | REA 能力矩阵与受控分析 | capabilities 列出 12 域与当前 Agent 内的提供器健康；analyze 经策略/默认只读授权/宿主 reaAuthorizer；已安装 dsh-rea-workbench 时自动接入 `mcp__rea__*` 工具，按能力域映射并可用 input.tool 选择；写/系统工具需宿主授权与工作台门禁 |

- 插件加载只初始化服务和注册工具，不打开数据库、不自动执行用户任务；数据库在第一次工作流调用时惰性打开。
- 默认数据库：`$DSH_HOME/forge/forge.db`（可用 `DSH_FORGE_DB` 或 `apply(ctx, { dbPath })` 覆盖；`:memory:` 用于测试）。
- 工作流元数据以 `workflow.created` 事件追加到现有 `events` 表，计划 JSON 以 artifact 持久化；不需要 schema 迁移。重载后凭 `workflowId` 可重新读取计划与任务状态。
- 默认授权使用 `createPolicyAuthorizer`，每个 `adapter.execute` 必须有匹配 scope 的审批；也可在实例化 `ForgeService` 时注入受信任宿主的 `authorize` 函数（测试/宿主自担风险）。
- 当 DSH 提供 `ctx.subagents` 时，`apply()` 自动注册 `dsh-native`（`dsh-forge/dsh-native`）。它调用 `ctx.subagents.startActivation({ provider, parent, delivery: 'caller', agentPreset?, ... })`，每个任务在调用 `forge_run` 的当前 DSH Agent 下作为托管子智能体运行；`research / architect / reviewer / evidence-analyst` 默认映射到 `forge-readonly`（只读文件、搜索、任务清单，不含 shell/写入/网络），缺失只读预设时 fail-closed。其他角色沿用当前 DSH 预设和父模型路由。依赖结果包在 UNTRUSTED_DATA 边界中，只能作为数据处理。插件自身不启动 Ghidra/JADX/Frida/Playwright 等外部应用，也不把子智能体未完成的结果当作成功。
- 默认选择顺序：已按 `role` 注册的外部 Adapter 优先；否则使用 `dsh-native`；都没有时仍报告未注册 Adapter。外部 Adapter 由可信宿主通过 `service.registerAdapter(name, adapter)` 注册（或 `apply` 配置 `adapters` 注入）；可用 `apply(ctx, { native: false })` 禁用内置原生执行器，或用 `nativeProvider` / `native.providerName` 指定 DSH provider（默认 `spawn`）。
- `forge_plan` 可选 `craft` 上下文（mode/rules/requirements/plan/specText）；计划带 craft 且配置 `workspaceRoot` 时，`forge_run` 初始化 `ProjectWorkspace` 与 `BuildWorkspace`，在 build/check/review/deliver 前经宿主 `craftAuthorizer` 调用 `prepareCraft`，将合同 artifact 哈希绑定进任务并复用；授权不能由计划提供。准备失败会 `needs_replan`。
- `forge_run` 需要由真实 DSH Agent 调用：原生执行器要求当前调用上下文提供父 Agent（`exec.agent`），缺失时返回 `DSH_AGENT_REQUIRED`，不启动任务。宿主没有 `subagents` 服务时插件保留外部 Adapter 路径，不伪造原生执行。
- 原生执行器通过当前工作流控制器转发取消：中止时调用托管激活的 `dispose()` 并返回确认，由 Runtime 决定 CANCELLED / PAUSED；失败会记录真实错误。子智能体完成结果仅做“非空文本 + `stopReason=completed`”的结构校验，不替代独立验证或证据审计。
- `shutdown()`：置为关闭状态，向所有活动执行发出取消请求，等待执行 Promise 落盘，再关闭自有数据库连接；关闭后的工具调用返回 `SERVICE_CLOSED`，不会领取新任务。再次加载同一 `dbPath` 可读取旧状态。

## 边界

- 调度器支持心跳、超时、取消信号、执行次数上限、进程内全局/项目并发额度、项目写锁和显式错误分类重试；默认重试退避为 1s 起、指数增长并带抖动，宿主可用 `retryDelayMs` 覆盖。权限/验证/证据/规格/Schema 类错误不会自动重试；同一任务自动重试需要新的审批。外部进程是否停止取决于执行器是否响应信号。额度与写锁不跨进程，尚无 OS 隔离或模型 token/费用额度预算。不要注册不可信执行器。
- 策略回调和审批存储必须由可信宿主控制。审批摘要本身不提供身份认证；`ForgeService` 将审批持久化到 SQLite 并在 adapter.execute 成功匹配时事务消费一次，旧 `forge` 模型工具已禁止签发审批（`POLICY_HOST_ONLY`）。库级 `grantApproval` 只应由受信宿主调用。通用 `createPolicyAuthorizer` 的审批存储仍由调用方宿主负责。
- 调度器将结果产物登记和任务完成放在同一事务。单独调用 `putArtifact` 仍可登记尚未关联任务的产物。
- 数据库保留 `src/core/task.js` 的状态迁移历史。暂停和取消会撤销租约，宿主仍需停止实际执行体。
- 任务输出完成事件与输出 artifact 都记录 `inputs`（evidenceBindingDigest / evidenceIds / specRef / planRevision / buildContractHash）。输出 artifact 的 `kind` 为 `forge.task.output` 时还携带工作流 `correlationId`、`artifact_contract`（`forge.artifact.contract`，含生产器、subject、输入、输出/收集产物哈希、验证、可选 Craft 合同与可校验 digest），封装在 `output` 中的是 Adapter 原始结果；`task.finished` 与任务状态记录 `artifactContractDigest`。没有输入绑定的直接 Runtime 调用保持原始输出 JSON。报告列出失败/阻塞项、证据来源、已验证/未验证项和残余风险。`dsh-forge/craft-bridge` 可将 Craft 文件证据导入 SQLite，保留来源、限制与派生关系的父级顺序。
- 报告在证据账本/规格绑定读取失败时不再静默降级：`reportError` 与 limitations 会明确标注“仅任务状态、证据不完整”，Markdown 同时输出证据来源与 limitations。
- 文件访问经过应用层检查。可选的本地容器适配器提供独立构建进程，`/work` 只读、专用 `/out` 导出，宿主侧校验路径/大小/类型/哈希并清理容器与临时输出；Ubuntu CI 曾运行真实容器验收，本轮发布前需重新确认。目标环境、REA 外部分析服务及真实模型端到端仍需验证。详见 `CONTAINER_BUILD.md`。

运行 `npm test` 验证持久化、依赖、租约恢复、审批绑定与策略拒绝。运行 `npm run check` 执行完整的本地静态检查和测试。

真实 DSH 生命周期测试可通过 `npm ci --ignore-scripts --prefix tests/real-dsh` 和 `node tests/real-dsh/smoke.mjs`、`node tests/real-dsh/plugin-smoke.mjs` 运行。测试固定依赖版本，无需模型凭据。原生调度已由 `tests/unit/dsh-native.test.mjs`、`tests/integration/forge-service.test.mjs` 与安装中的 DSH 0.4.1-alpha.1 真实 `SubagentRuntime` 宿主级冒烟（测试模型响应）验证。

数据库版本 7 依次包含持久化 `approvals`（仅存 nonce 哈希、action/scope、过期与消费时间）、`knowledge` 与 `knowledge_search` FTS5、`artifact_files` 外部产物引用。升级会从旧版本迁移且可重复执行。`EvidenceLedger.search` 支持 ID、源哈希和关键词检索；`retrieve` 按精确字段（ID/哈希/路径/符号）、标签、全文、关系图、可选向量 Provider 顺序返回并明确降级；`canonical`/`listCanonical` 输出统一 Evidence 2.0 投影（缺失 confidence/claim_type 保持 null，`verified` 只来自独立确认）。`related` 支持项目范围内的证据关系遍历。可信宿主可传入可见范围过滤结果。`KnowledgeBase` 提供项目范围的 append-only 知识、revision、关系遍历与分层 retrieve。

`dsh-forge/workspace` 提供 `ProjectWorkspace`：项目目录布局（original/capture/evidence/analysis/specifications/build/checks/checkpoints/agents/reports）、`project.json`、越界/符号链接拒绝、`original/` 只读、临时文件+fsync+SHA-256 校验+原子改名。`ForgeService` 配置 `workspaceRoot` 时在 `forge_plan` 初始化对应项目目录；未配置时保持原有数据库行为。该模块是应用层文件边界，不替代 OS 隔离。

产物存储（v1.6.0 起）：`ForgeService` 默认启用外置 `artifactDirectory`（`<workspaceRoot>/artifacts`，否则 `<db 目录>/forge-data/artifacts`），`ForgeStore` 在 `artifact_files` 记录绝对路径、大小，`artifacts.content` 留空；读取时重新计算并校验 SHA-256，文件缺失/篡改直接报错。直接 `new ForgeStore(dbPath)` 且未传 `artifactDirectory` 时保持 BLOB 兼容；这是显式兼容策略，不是外置默认路径。`service.resources()` 返回进程内调度/写锁快照。

v1.6.1：`apply()` 在存在 DSH tools 服务时默认注册 `rea-workbench` 提供器（`autoReaTools:false` 可关闭，`reaProviders`/`reaEngine` 可覆盖），每次调用解析当前 Agent 的 `mcp__rea__*` 工具；默认授权仅放行本地有界分析与只读映射，写/系统工具必须由宿主 `reaAuthorizer` 授权并经过工作台门禁。`package.json.engines.dsh` 固定为 `^0.4.1-alpha.1`。
