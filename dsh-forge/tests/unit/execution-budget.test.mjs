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
  const budget = new ExecutionBudget(join(dir, 'budget.db'), { limitMicros: 100 })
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
      concurrency: 1, executionBudget: budget, estimateCostMicros: () => 60, measureCostMicros: ({ output }) => output.cost })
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
  const budget = new ExecutionBudget(join(dir, 'budget.db'), { limitMicros: 100 })
  const store = new ForgeStore(':memory:')
  try {
    const registry = new AdapterRegistry()
    registry.register('writer', { enforcesCostLimit: true,
      execute(task) { if (task.id === 'a') throw new Error('provider disconnected'); return {} }, verify: () => true })
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a', stage: 'build' }, { id: 'b', title: 'b', stage: 'build' }])
    const results = await runReadyTasks({ store, project, registry, selectAdapter: () => 'writer', authorize: () => true,
      concurrency: 1, executionBudget: budget, estimateCostMicros: () => 30, measureCostMicros: () => 50 })
    assert.ok(results.some(result => result.errorClass === 'budget_overrun'))
    assert.equal(budget.snapshot(project).held, 30)
    assert.equal(budget.snapshot(project).spent, 50)
  } finally { store.close(); budget.close(); await rm(dir, { recursive: true, force: true }) }
})
