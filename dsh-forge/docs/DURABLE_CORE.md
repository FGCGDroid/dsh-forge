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

任务 ID 在数据库内全局唯一。依赖批次会验证环路和项目范围。领取任务时生成租约，只有有效租约才能完成任务。进程中断后调用 `recoverExpired(project)` 将过期任务重新置为待执行。检查点保存状态快照，尚不支持回滚数据库。

`dsh-forge/runtime` 导出 `AdapterRegistry`、`runReadyTasks` 和 `createPolicyAuthorizer`。调用方注册可信的 `execute` 和 `verify` 函数，提供 `selectAdapter` 和 `authorize`。授权缺失或不通过时不会执行。`createPolicyAuthorizer` 可从调用方提供的可信审批存储查找审批，审批范围绑定项目、任务、适配器和尝试次数。

`dsh-forge/planner` 生成 REA、Craft 或 Hybrid 阶段计划（Hybrid 含独立的 `review` 阶段，`deliver` 依赖真实存在的 `check` 与 `review`）。`dsh-forge/plan-validator`（也可从 `dsh-forge/planner` 导入）导出 `validatePlan(plan)`，返回 `{ valid, errors, topologicalOrder? }`；错误码覆盖 `DUPLICATE_TASK_ID`、`MISSING_DEPENDENCY`、`SELF_DEPENDENCY`、`CYCLE_DETECTED`、`INVALID_STAGE`、`UNREACHABLE_TASK`（结构错误另有 `INVALID_PLAN` / `INVALID_TASK`）。`planGoal` 与 `submitPlan` 都会在返回/持久化前执行校验；无效计划抛出 `PlanValidationError`（`.errors` 为结构化错误数组），且不会写入任务或计划产物。`dsh-forge/dsh-workflow` 的 `runDshPlan` 使用宿主的 `agents.create`、`followup`、`whenIdle` 和 `dispose`。调用方必须提供角色权限配置、输入筛选、结果采集、验证和授权函数。输入筛选函数接收直接依赖的产物，由可信宿主决定哪些内容可以交给下一阶段。宿主 API 参考 [DSH Agent 文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/core/agent/README.md)。

## ForgeService 与 DSH 工具入口（P0-B）

`dsh-forge/forge-service`（也由 `index.js` 导出）提供 `ForgeService`。插件 `apply()` 为每次插件加载创建一个 `ForgeService` 实例并通过 `dshForge` 服务暴露；旧的 `forge` 契约工具保留，新增 6 个 DSH 工具：

| 工具 | 作用 | 关键语义 |
|---|---|---|
| `forge_plan` | `goal + mode + constraints + acceptance` → `planGoal → validatePlan → submitPlan` | 返回 `workflowId / planId / planHash / taskCount / status:planned`；只持久化计划，不执行任务 |
| `forge_run` | 启动统一 Runtime（`runReadyTasks`） | 只领取属于本计划的 READY 任务；默认由 DSH 原生执行器 `dsh-native` 启动当前父 Agent 下的托管子智能体，沿用当前 DSH 预设/工具/模型；立即返回 `running`，不阻塞工具调用 |
| `forge_status` | 按 `workflowId` / `planId` 查询 | 读取同一 SQLite 中的真实任务状态、计数与 `active / cancelRequested`；不据计划存在而谎报完成 |
| `forge_approve` | 签发 `adapter.execute` 审批 | 绑定 `project + taskId + adapterName + attempt` 与 TTL（默认 5 分钟，最大 24 小时）；不返回令牌；DSH 在 `tools/pre-execute` 上以 `ask` 要求用户确认后才执行 |
| `forge_cancel` | 请求取消活动执行 | 触发 Runtime 的 AbortSignal；返回 `cancel_requested`、`terminated:false`；最终状态必须查询 `forge_status`，Runtime 当前会把被中止的领租任务置为 `PAUSED` |
| `forge_report` | 生成编排报告 | 只反映持久化状态与限制说明；不替代独立验证、证据台账校验或产物审计 |

- 插件加载只初始化服务和注册工具，不打开数据库、不自动执行用户任务；数据库在第一次工作流调用时惰性打开。
- 默认数据库：`$DSH_HOME/forge/forge.db`（可用 `DSH_FORGE_DB` 或 `apply(ctx, { dbPath })` 覆盖；`:memory:` 用于测试）。
- 工作流元数据以 `workflow.created` 事件追加到现有 `events` 表，计划 JSON 以 artifact 持久化；不需要 schema 迁移。重载后凭 `workflowId` 可重新读取计划与任务状态。
- 默认授权使用 `createPolicyAuthorizer`，每个 `adapter.execute` 必须有匹配 scope 的审批；也可在实例化 `ForgeService` 时注入受信任宿主的 `authorize` 函数（测试/宿主自担风险）。
- 当 DSH 提供 `ctx.subagents` 时，`apply()` 自动注册 `dsh-native`（`dsh-forge/dsh-native`）。它调用 `ctx.subagents.startActivation({ provider, parent, delivery: 'caller', ... })`，每个任务在调用 `forge_run` 的当前 DSH Agent 下作为托管子智能体运行；子智能体沿用当前 DSH 预设、可用工具和父模型路由。插件自身不启动 Ghidra/JADX/Frida/Playwright 等外部应用，也不把子智能体未完成的结果当作成功。
- 默认选择顺序：已按 `role` 注册的外部 Adapter 优先；否则使用 `dsh-native`；都没有时仍报告未注册 Adapter。外部 Adapter 由可信宿主通过 `service.registerAdapter(name, adapter)` 注册（或 `apply` 配置 `adapters` 注入）；可用 `apply(ctx, { native: false })` 禁用内置原生执行器，或用 `nativeProvider` / `native.providerName` 指定 DSH provider（默认 `spawn`）。
- `forge_run` 需要由真实 DSH Agent 调用：原生执行器要求当前调用上下文提供父 Agent（`exec.agent`），缺失时返回 `DSH_AGENT_REQUIRED`，不启动任务。宿主没有 `subagents` 服务时插件保留外部 Adapter 路径，不伪造原生执行。
- 原生执行器通过当前工作流控制器转发取消：中止时调用托管激活的 `dispose()`，并按 Runtime 的统一语义将中止任务记为 `PAUSED`；失败会记录真实错误。子智能体完成结果仅做“非空文本 + `stopReason=completed`”的结构校验，不替代独立验证或证据审计。
- `shutdown()`：置为关闭状态，向所有活动执行发出取消请求，等待执行 Promise 落盘，再关闭自有数据库连接；关闭后的工具调用返回 `SERVICE_CLOSED`，不会领取新任务。再次加载同一 `dbPath` 可读取旧状态。

## 边界

- 调度器支持心跳、超时、取消信号、执行次数上限和显式错误分类重试。权限拒绝不会自动重试。外部进程是否停止取决于执行器是否响应信号。尚无进程隔离或模型额度预算。不要注册不可信执行器。
- 策略回调和审批存储必须由可信宿主控制。此处的审批摘要本身不提供身份认证或一次性消费。
- 调度器将结果产物登记和任务完成放在同一事务。单独调用 `putArtifact` 仍可登记尚未关联任务的产物。
- 数据库保留 `src/core/task.js` 的状态迁移历史。暂停和取消会撤销租约，宿主仍需停止实际执行体。
- 文件访问经过应用层检查。可选的本地容器适配器提供独立构建进程，Ubuntu CI 已运行真实容器验收。目标环境、REA 外部分析服务及真实模型端到端仍需验证。详见 `CONTAINER_BUILD.md`。

运行 `npm test` 验证持久化、依赖、租约恢复、审批绑定与策略拒绝。运行 `npm run check` 执行完整的本地静态检查和测试。

真实 DSH 生命周期测试可通过 `npm ci --ignore-scripts --prefix tests/real-dsh` 和 `node tests/real-dsh/smoke.mjs`、`node tests/real-dsh/plugin-smoke.mjs` 运行。测试固定依赖版本，无需模型凭据。原生调度已由 `tests/unit/dsh-native.test.mjs`、`tests/integration/forge-service.test.mjs` 与安装中的 DSH 0.4.1-alpha.1 真实 `SubagentRuntime` 宿主级冒烟（测试模型响应）验证。

数据库版本 4 为证据建立全文索引，升级时会索引已有记录。`EvidenceLedger.search` 支持 ID、源哈希和关键词检索，`related` 支持项目范围内的证据关系遍历。可信宿主可传入可见范围过滤结果。
