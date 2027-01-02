# 执行费用预算

宿主可为 ForgeService 或插件 `apply` 配置 `budgetDbPath`、`budgetLimitMicros` 和 `estimateCostMicros`。所有进程须使用同一可信本地 SQLite 文件、相同限额及货币单位。预算按项目累计，默认不启用。

```js
const config = {
  budgetDbPath: 'forge-data/budget.db',
  budgetLimitMicros: 1_000_000,
  estimateCostMicros: ({ task }) => estimateProviderUpperBound(task),
  measureCostMicros: ({ output }) => readTrustedFinalUsage(output),
}
```

金额使用整数微单位。估算器返回单次调用的费用上限。执行器须声明 `enforcesCostLimit: true`，并实际在提供商侧执行 `execution.maxCostMicros` 上限。未声明的执行器会被拒绝。当前 DSH 原生执行器未声明此能力，需宿主接入经验证的限额执行器后使用。

运行前原子预留额度。可选的测量回调须返回可信的最终实际费用，未配置时按预留全额记账。异常、中断或费用读取失败时预留保留，避免重复使用未知额度。实际费用超过预留时记录超额并使任务失败。提供商费用限制依赖执行器落实。

宿主可通过 `dsh-forge/execution-budget` 导入 `ExecutionBudget`，使用 `snapshot(project)` 查看记录，在确认最终费用后调用 `settle(project, executionId, actualMicros)` 对账，最后调用 `close()`。已结算记录只允许相同金额的幂等确认。数据库文件需由可信宿主管理。

运行 `node --test tests/unit/execution-budget.test.mjs` 验证持久化、跨进程预留、超额及失败处理。
