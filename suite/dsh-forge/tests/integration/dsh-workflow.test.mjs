import test from 'node:test'
import assert from 'node:assert/strict'
import { ForgeStore } from '../../src/core/durable-store.js'
import { planGoal, submitPlan } from '../../src/orchestration/planner.js'
import { runDshPlan } from '../../src/orchestration/dsh-workflow.js'
import { AdapterRegistry, runReadyTasks } from '../../src/orchestration/runtime.js'

test('DSH workflow scopes roles, verifies results and leaves unrelated tasks untouched', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'unrelated', title: 'unrelated' }])
    const plan = planGoal({ goal: 'Inspect sample', mode: 'rea', acceptance: ['Report evidence'] })
    submitPlan(store, project, plan)
    const roles = [], disposed = []
    const agents = { async create({ setup }) {
      const agent = { async followup(message) { this.message = message }, async whenIdle() {}, async cancel() {} }
      await setup({}, agent)
      return { agent, async dispose() { disposed.push(agent) } }
    } }
    const results = await runDshPlan({ store, project, plan, agents,
      configureAgent: (_ctx, _agent, task) => { roles.push(task.role) },
      prepareInput: ({ dependencies }) => dependencies.length ? JSON.stringify(dependencies.map(d => ({
        taskId: d.taskId, output: JSON.parse(d.content.toString()).message.split('\n')[0],
      }))) : undefined,
      collectResult: ({ agent }) => ({ message: agent.message.content[0].text }),
      verifyResult: (output, task) => output.message.startsWith(task.title),
      authorize: () => true,
    })
    assert.equal(results.length, plan.tasks.length)
    assert.ok(results.every(r => r.state === 'succeeded'))
    assert.equal(disposed.length, plan.tasks.length)
    assert.ok(roles.includes('reverse-analyst'))
    const second = store.getDependencyResults(project, plan.tasks[1].id)
    assert.equal(second[0].taskId, plan.tasks[0].id)
    assert.ok(JSON.parse(second[0].content.toString()).message.startsWith(plan.tasks[0].title))
    assert.ok(JSON.parse(store.getDependencyResults(project, plan.tasks[2].id)[0].content.toString()).message.includes(plan.tasks[0].id))
    assert.equal(store.getTaskState(project, 'unrelated').status, 'READY')
  } finally { store.close() }
})

test('timeouts abort adapter work and do not mark it successful', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const registry = new AdapterRegistry()
    let aborted = false
    registry.register('slow', { execute: (_task, { signal }) => new Promise(() => {
      signal.addEventListener('abort', () => { aborted = true }, { once: true })
    }), verify: () => true })
    const result = await runReadyTasks({ store, project, registry, selectAdapter: () => 'slow',
      authorize: () => true, timeoutMs: 20 })
    assert.equal(aborted, true)
    assert.equal(result[0].state, 'timed_out')
    assert.equal(result[0].cancelConfirmed, false)
    assert.equal(store.getTaskState(project, 'a').status, 'TIMED_OUT')
    assert.equal(store.getTaskState(project, 'a').uncertain, true)
  } finally { store.close() }
})

test('cancelled runs pause and invalidate the active lease', async () => {
  const store = new ForgeStore(':memory:'), controller = new AbortController()
  try {
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const registry = new AdapterRegistry()
    registry.register('slow', { execute: () => { controller.abort(); return new Promise(() => {}) }, verify: () => true })
    const result = await runReadyTasks({ store, project, registry, selectAdapter: () => 'slow',
      authorize: () => true, signal: controller.signal })
    assert.equal(result[0].state, 'paused')
    assert.equal(store.getTaskState(project, 'a').status, 'PAUSED')
  } finally { store.close() }
})

test('explicit retry classification respects attempt and execution budgets', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a' }, { id: 'b', title: 'b' }])
    const registry = new AdapterRegistry()
    registry.register('retry', {
      execute: task => { if (task.attempt === 1) throw new Error('temporary'); return { ok: true } },
      verify: output => output.ok,
    })
    const options = { store, project, registry, selectAdapter: () => 'retry', authorize: () => true,
      shouldRetry: () => true, maxAttempts: 2, concurrency: 1 }
    const first = await runReadyTasks({ ...options, maxExecutions: 1 })
    assert.equal(first[0].state, 'retrying')
    const rest = await runReadyTasks(options)
    assert.ok(rest.some(r => r.id === 'a' && r.state === 'succeeded'))
    assert.ok(rest.some(r => r.id === 'b' && r.state === 'succeeded'))
    store.addTasks(project, [{ id: 'denied', title: 'denied' }])
    const denied = await runReadyTasks({ ...options, authorize: () => false })
    assert.equal(denied.length, 1)
    assert.equal(denied[0].state, 'failed')
  } finally { store.close() }
})
