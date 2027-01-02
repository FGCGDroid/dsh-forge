import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { ExecutionBudget } from '../../src/security/execution-budget.js'
import { ForgeStore } from '../../src/core/durable-store.js'
import { AdapterRegistry, runReadyTasks } from '../../src/orchestration/runtime.js'

test('reservations are durable, scoped, and reconciled idempotently', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-budget-'))
  const path = join(dir, 'budget.db')
  const budget = new ExecutionBudget(path, { limitMicros: 100 })
  const other = new ExecutionBudget(path, { limitMicros: 90 })
  try {
    budget.reserve('p', 'a', 70)
    assert.throws(() => budget.reserve('p', 'b', 31), { code: 'BUDGET_EXCEEDED' })
    assert.throws(() => budget.reserve('p', 'a', 1), { code: 'BUDGET_DUPLICATE' })
    assert.throws(() => other.reserve('p', 'b', 1), { code: 'BUDGET_LIMIT_MISMATCH' })
    budget.reserve('q', 'a', 100)
    assert.deepEqual(budget.settle('p', 'a', 40), { reserved: 70, actual: 40, overrun: false })
    budget.settle('p', 'a', 40)
    assert.throws(() => budget.settle('p', 'a', 41))
    budget.reserve('p', 'b', 60)
    assert.equal(budget.snapshot('p').available, 0)
    budget.settle('p', 'b', 80)
    assert.equal(budget.snapshot('p').spent, 120)
    assert.throws(() => budget.reserve('p', 'c', 1), { code: 'BUDGET_EXCEEDED' })
  } finally { other.close(); budget.close(); await rm(dir, { recursive: true, force: true }) }
})

test('independent processes cannot over-reserve a shared budget', { timeout: 30000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-budget-process-'))
  const path = join(dir, 'budget.db')
  const budget = new ExecutionBudget(path, { limitMicros: 30 })
  const children = []
  try {
    const codes = await Promise.all(Array.from({ length: 4 }, (_, index) => {
      const child = fork(new URL('../fixtures/budget-worker.mjs', import.meta.url), [path, String(index)], { execArgv: [] })
      children.push(child)
      return once(child, 'exit').then(([code]) => code)
    }))
    assert.deepEqual(codes.sort(), [0, 0, 0, 2])
    assert.equal(budget.snapshot('project').held, 30)
  } finally {
    for (const child of children) child.kill()
    budget.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('runtime enforces adapter capability and records final usage before verification', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-budget-runtime-'))
  const budget = new ExecutionBudget(join(dir, 'budget.db'), { limitMicros: 100, unit: 'USD' })
  const store = new ForgeStore(':memory:')
  try {
    const registry = new AdapterRegistry()
    let calls = 0
    registry.register('writer', {
      enforcesCostLimit: true,
      execute(_task, { execution }) { calls++; assert.equal(execution.maxCostMicros, 60); return { cost: 20 } },
      verify: () => true,
    })
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a', stage: 'build' }, { id: 'b', title: 'b', stage: 'build' }])
    const results = await runReadyTasks({ store, project, registry, selectAdapter: () => 'writer', authorize: () => true,
      concurrency: 1, executionBudget: budget, estimateCostMicros: () => 60,
      measureCostMicros: ({ task, output }) => ({ amountMicros: output.cost, unit: 'USD', source: 'test-provider', receiptId: task.id }),
      verifyCostUsage: ({ usage }) => usage.source === 'test-provider' })
    assert.equal(calls, 2)
    assert.ok(results.every(result => result.state === 'succeeded'))
    assert.equal(budget.snapshot(project).spent, 40)

    registry.register('unsupported', { execute() { throw new Error('must not run') }, verify: () => true })
    store.addTasks(project, [{ id: 'c', title: 'c', stage: 'build' }])
    const denied = await runReadyTasks({ store, project, registry, selectAdapter: () => 'unsupported', authorize: () => true,
      concurrency: 1, executionBudget: budget, estimateCostMicros: () => 10 })
    assert.equal(denied[0].errorClass, 'budget_adapter_unsupported')
    assert.equal(budget.snapshot(project).entries.length, 2)
  } finally { store.close(); budget.close(); await rm(dir, { recursive: true, force: true }) }
})

test('unknown costs remain reserved and reported overruns fail the task', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-budget-failure-'))
  const budget = new ExecutionBudget(join(dir, 'budget.db'), { limitMicros: 100, unit: 'USD' })
  const store = new ForgeStore(':memory:')
  try {
    const registry = new AdapterRegistry()
    registry.register('writer', { enforcesCostLimit: true,
      execute(task) { if (task.id === 'a') throw new Error('provider disconnected'); return {} }, verify: () => true })
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a', stage: 'build' }, { id: 'b', title: 'b', stage: 'build' }])
    const results = await runReadyTasks({ store, project, registry, selectAdapter: () => 'writer', authorize: () => true,
      concurrency: 1, executionBudget: budget, estimateCostMicros: () => 30,
      measureCostMicros: ({ task }) => ({ amountMicros: 50, unit: 'USD', source: 'test-provider', receiptId: task.id }),
      verifyCostUsage: () => true })
    assert.ok(results.some(result => result.errorClass === 'budget_overrun'))
    assert.equal(budget.snapshot(project).held, 30)
    assert.equal(budget.snapshot(project).spent, 50)
  } finally { store.close(); budget.close(); await rm(dir, { recursive: true, force: true }) }
})

test('units and receipt identity prevent mixed or reused usage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-budget-unit-'))
  const path = join(dir, 'budget.db')
  const budget = new ExecutionBudget(path, { limitMicros: 100, unit: 'USD' })
  const other = new ExecutionBudget(path, { limitMicros: 100, unit: 'EUR' })
  try {
    budget.reserve('p', 'a', 40)
    budget.reserve('p', 'b', 40)
    assert.throws(() => other.reserve('p', 'c', 1), { code: 'BUDGET_UNIT_MISMATCH' })
    const receipt = { amountMicros: 10, unit: 'USD', source: 'provider', receiptId: 'receipt-1' }
    assert.throws(() => budget.settleUsage('p', 'a', { ...receipt, unit: 'EUR' }), { code: 'BUDGET_USAGE_INVALID' })
    budget.settleUsage('p', 'a', receipt)
    budget.settleUsage('p', 'a', receipt)
    assert.throws(() => budget.settleUsage('p', 'b', receipt), { code: 'BUDGET_USAGE_INVALID' })
    assert.equal(budget.snapshot('p').held, 40)
    assert.equal(budget.snapshot('p').unit, 'USD')
  } finally { other.close(); budget.close(); await rm(dir, { recursive: true, force: true }) }
})

test('cancelled or unverified executions retain their reservations', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-budget-cancel-'))
  const budget = new ExecutionBudget(join(dir, 'budget.db'), { limitMicros: 100, unit: 'USD' })
  const store = new ForgeStore(':memory:')
  const controller = new AbortController()
  try {
    const registry = new AdapterRegistry()
    registry.register('writer', { enforcesCostLimit: true,
      execute(task) {
        if (task.id === 'cancel') { controller.abort(new Error('cancelled')); return new Promise(() => {}) }
        return {}
      }, cancel: () => ({ confirmed: true }), verify: () => true })
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'cancel', title: 'cancel', stage: 'build' }])
    const common = { store, project, registry, selectAdapter: () => 'writer', authorize: () => true,
      concurrency: 1, executionBudget: budget, estimateCostMicros: () => 20,
      measureCostMicros: () => ({ amountMicros: 1, unit: 'USD', source: 'provider', receiptId: 'r' }),
      verifyCostUsage: () => false }
    const cancelled = await runReadyTasks({ ...common, signal: controller.signal })
    assert.equal(cancelled[0].state, 'cancelled')
    store.addTasks(project, [{ id: 'unverified', title: 'unverified', stage: 'build' }])
    const rejected = await runReadyTasks(common)
    assert.equal(rejected[0].errorClass, 'budget_usage_invalid')
    assert.equal(budget.snapshot(project).held, 40)
  } finally { store.close(); budget.close(); await rm(dir, { recursive: true, force: true }) }
})
