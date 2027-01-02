# 执行费用预算

宿主可为 ForgeService 或插件 `apply` 配置 `budgetDbPath`、`budgetLimitMicros` 和 `estimateCostMicros`。所有进程须使用同一可信本地 SQLite 文件、相同限额及货币单位。预算按项目累计，默认不启用。

```js
const config = {
  budgetDbPath: 'forge-data/budget.db',
  budgetLimitMicros: 1_000_000,
  budgetUnit: 'USD',
  estimateCostMicros: ({ task }) => estimateProviderUpperBound(task),
  measureCostMicros: ({ execution }) => readProviderReceipt(execution.executionId),
  verifyCostUsage: ({ project, execution, usage }) => verifyProviderReceipt(project, execution, usage),
}
```

金额使用指定单位的整数微单位。估算器返回单次调用的费用上限。执行器须声明 `enforcesCostLimit: true`，并实际在提供商侧执行 `execution.maxCostMicros` 和 `execution.costUnit` 上限。未声明的执行器会被拒绝。当前 DSH 原生执行器未声明此能力，需宿主接入经验证的限额执行器后使用。

运行前原子预留额度。测量回调返回 `{ amountMicros, unit, source, receiptId }`，宿主须通过 `verifyCostUsage` 核验提供商凭据、项目、执行 ID 和最终费用。模型输出不能作为可信凭据。重复凭据与单位不一致会被拒绝。未配置测量时按预留全额记账。异常、中断或核验失败时保留预留。超额记录后任务失败。旧数据库迁移后单位为 `unspecified`，不得直接当作新单位使用，需人工核对后迁移或使用新数据库。

宿主可通过 `dsh-forge/execution-budget` 导入 `ExecutionBudget`，使用 `snapshot(project)` 查看记录，在确认最终费用后调用 `settle(project, executionId, actualMicros)` 对账，最后调用 `close()`。已结算记录只允许相同金额的幂等确认。数据库文件需由可信宿主管理。

运行 `node --test tests/unit/execution-budget.test.mjs` 验证持久化、跨进程预留、超额及失败处理。
