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

## 边界

- 调度器支持心跳、超时、取消信号、执行次数上限和显式错误分类重试。权限拒绝不会自动重试。外部进程是否停止取决于执行器是否响应信号。尚无进程隔离或模型额度预算。不要注册不可信执行器。
- 策略回调和审批存储必须由可信宿主控制。此处的审批摘要本身不提供身份认证或一次性消费。
- 调度器将结果产物登记和任务完成放在同一事务。单独调用 `putArtifact` 仍可登记尚未关联任务的产物。
- 数据库保留 `src/core/task.js` 的状态迁移历史。暂停和取消会撤销租约，宿主仍需停止实际执行体。
- 文件访问经过应用层检查。可选的本地容器适配器提供独立构建进程，Ubuntu CI 已运行真实容器验收。目标环境、REA 外部分析服务及真实模型端到端仍需验证。详见 `CONTAINER_BUILD.md`。

运行 `npm test` 验证持久化、依赖、租约恢复、审批绑定与策略拒绝。运行 `npm run check` 执行完整的本地静态检查和测试。

真实 DSH 生命周期测试可通过 `npm ci --ignore-scripts --prefix tests/real-dsh` 和 `node tests/real-dsh/smoke.mjs` 运行。测试固定依赖版本，无需模型凭据。

数据库版本 4 为证据建立全文索引，升级时会索引已有记录。`EvidenceLedger.search` 支持 ID、源哈希和关键词检索，`related` 支持项目范围内的证据关系遍历。可信宿主可传入可见范围过滤结果。
