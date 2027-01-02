import { ExecutionBudget } from '../../src/security/execution-budget.js'

const budget = new ExecutionBudget(process.argv[2], { limitMicros: 30 })
try {
  budget.reserve('project', process.argv[3], 10)
} catch (error) {
  if (error.code !== 'BUDGET_EXCEEDED') throw error
  process.exitCode = 2
} finally { budget.close() }
