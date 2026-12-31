import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

import { ForgeStore } from '../../src/core/durable-store.js'
import { AdapterRegistry, runReadyTasks } from '../../src/orchestration/runtime.js'

const authorize = () => true

test('P1-A：上游失败传播到传递依赖并记录 blockedBy，显式重试后可解除阻塞', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('failure propagation')
    store.addTasks(project, [
      { id: 'a', title: 'a' },
      { id: 'b', title: 'b', dependencies: ['a'] },
      { id: 'c', title: 'c', dependencies: ['b'] },
      { id: 'd', title: 'independent' },
    ])
    const registry = new AdapterRegistry()
    registry.register('test', {
      async execute(task) {
        if (task.id === 'a') throw Object.assign(new Error('upstream exploded'), { code: 'UPSTREAM' })
        return { ok: true, id: task.id }
      },
      verify: (output) => output.ok === true,
    })
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'test', authorize, concurrency: 1, timeoutMs: 5000,
    })
    assert.deepEqual(results.map((item) => [item.id, item.state]), [['a', 'failed'], ['d', 'succeeded']])
    const b = store.getTaskState(project, 'b')
    const c = store.getTaskState(project, 'c')
    assert.equal(b.status, 'BLOCKED')
    assert.ok(b.blockedBy.includes('a'))
    assert.equal(c.status, 'BLOCKED')
    assert.ok(c.blockedBy.includes('b'))
    assert.ok(c.blockedBy.includes('a'), '传递依赖应追溯根失败原因')
    assert.equal(store.getTaskState(project, 'd').status, 'SUCCEEDED')
    assert.equal(store.claim(project), null, '阻塞任务不可被领取')

    store.requeue(project, 'a', 3)
    assert.equal(store.getTaskState(project, 'b').status, 'READY')
    assert.equal(store.getTaskState(project, 'c').status, 'READY')
    assert.equal(store.getTaskState(project, 'b').blockedBy, undefined)
  } finally {
    store.close()
  }
})

test('P1-B：取消必须由 Adapter 明确确认，未确认时不得报 CANCELLED', async () => {
  const store = new ForgeStore(':memory:')
  try {
    for (const confirmed of [true, false]) {
      const project = store.createProject(`cancel-${confirmed}`)
      const taskId = `a-${confirmed}`
      store.addTasks(project, [{ id: taskId, title: 'a' }])
      let startedResolve
      const started = new Promise((resolve) => { startedResolve = resolve })
      let cancelExecution
      const registry = new AdapterRegistry()
      registry.register('slow', {
        execute(task, { execution }) {
          startedResolve(execution)
          return new Promise(() => {})
        },
        cancel(execution) {
          cancelExecution = execution
          return { confirmed }
        },
        verify: () => true,
      })
      const runController = new AbortController()
      const running = runReadyTasks({
        store, project, registry, selectAdapter: () => 'slow', authorize,
        concurrency: 1, timeoutMs: 60000, signal: runController.signal, cancelGraceMs: 100,
      })
      const execution = await started
      assert.match(execution.executionId, /^[0-9a-f-]{36}$/)
      assert.equal(execution.fencingToken, 1)
      assert.equal(execution.idempotencyKey, `${project}:${taskId}`)
      runController.abort(new Error('user cancelled'))
      const results = await running
      assert.ok(cancelExecution, '取消必须真正调用 Adapter.cancel')
      assert.equal(cancelExecution.leaseId, execution.leaseId)
      if (confirmed) {
        assert.equal(results[0].state, 'cancelled')
        assert.equal(store.getTaskState(project, taskId).status, 'CANCELLED')
      } else {
        assert.equal(results[0].state, 'paused')
        const state = store.getTaskState(project, taskId)
        assert.equal(state.status, 'PAUSED')
        assert.equal(state.uncertain, true)
        assert.equal(state.cancelConfirmed, false)
      }
    }
  } finally {
    store.close()
  }
})

test('P1-B：超时进入 TIMED_OUT，取消确认结果被保留且不自动重试', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('timeout')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    let cancelCalled = 0
    const registry = new AdapterRegistry()
    registry.register('hang', {
      execute: () => new Promise(() => {}),
      cancel: () => { cancelCalled += 1; return { confirmed: true } },
      verify: () => true,
    })
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'hang', authorize,
      concurrency: 1, timeoutMs: 20, cancelGraceMs: 100,
    })
    assert.equal(cancelCalled, 1)
    assert.equal(results[0].state, 'timed_out')
    assert.equal(results[0].cancelConfirmed, true)
    const state = store.getTaskState(project, 'a')
    assert.equal(state.status, 'TIMED_OUT')
    assert.equal(state.cancelConfirmed, true)
    assert.notEqual(state.uncertain, true)
    assert.equal(store.claim(project), null)
  } finally {
    store.close()
  }
})

test('P1-A/B：结构化 verify、NEEDS_REPLAN 与稳定幂等键', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('verification')
    store.addTasks(project, [{ id: 'ok', title: 'ok' }, { id: 'replan', title: 'replan' }])
    const keys = []
    const registry = new AdapterRegistry()
    registry.register('test', {
      async execute(task, { execution }) {
        keys.push({ id: task.id, key: execution.idempotencyKey })
        if (task.id === 'replan') {
          throw Object.assign(new Error('evidence missing'), { code: 'EVIDENCE_INSUFFICIENT', needsReplan: true })
        }
        return { ok: true }
      },
      verify: (output) => output.ok === true ? { ok: true, checks: ['schema'] } : { ok: false },
    })
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'test', authorize, concurrency: 1, timeoutMs: 5000,
    })
    assert.ok(results.some((item) => item.id === 'ok' && item.state === 'succeeded'))
    assert.ok(results.some((item) => item.id === 'replan' && item.state === 'needs_replan'))
    assert.equal(store.getTaskState(project, 'replan').status, 'NEEDS_REPLAN')
    assert.equal(keys.find((item) => item.id === 'ok').key, `${project}:ok`)
    assert.equal(keys.find((item) => item.id === 'replan').key, `${project}:replan`)
  } finally {
    store.close()
  }
})

test('P1-B：healthCheck 失败时 fail-closed，不调用 execute 并记录错误分类', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('health-check')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    let called = 0
    const registry = new AdapterRegistry()
    registry.register('unavailable', {
      healthCheck: () => ({ available: false, reason: 'provider missing' }),
      async execute() { called += 1; return { ok: true } },
      verify: () => true,
    })
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'unavailable', authorize, timeoutMs: 1000,
    })
    assert.equal(called, 0)
    assert.equal(results[0].state, 'failed')
    assert.equal(results[0].errorClass, 'adapter_unavailable')
    assert.equal(store.getTaskState(project, 'a').lastErrorClass, 'adapter_unavailable')
  } finally { store.close() }
})

test('P1-B：collectArtifacts 额外产物与任务完成同事务登记，shutdown 结果可审计', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('collect-artifacts')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const registry = new AdapterRegistry()
    registry.register('collector', {
      async healthCheck() { return { available: true } },
      async execute() { return { ok: true } },
      verify: (output) => output.ok === true,
      collectArtifacts() {
        return [{ name: 'notes.txt', mediaType: 'text/plain', content: 'collected side artifact' }]
      },
      async shutdown() { return { cleaned: 1 } },
    })
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'collector', authorize, timeoutMs: 1000,
    })
    assert.equal(results[0].state, 'succeeded')
    const state = store.getTaskState(project, 'a')
    assert.equal(state.collectedArtifacts.length, 1)
    const ref = state.collectedArtifacts[0]
    assert.equal(ref.name, 'notes.txt')
    assert.equal(ref.hash, createHash('sha256').update('collected side artifact').digest('hex'))
    assert.equal(store.getArtifact(project, ref.hash).content.toString('utf8'), 'collected side artifact')
    const audited = []
    const report = await registry.shutdownAll({ audit: async (entry) => { audited.push(entry) } })
    assert.equal(report[0].status, 'ok')
    assert.equal(audited.length, 1)
    assert.equal(audited[0].name, 'collector')
  } finally { store.close() }
})

test('P1-B：挂起的 healthCheck 也受执行超时约束，不能卡死 worker', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('health-timeout')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const registry = new AdapterRegistry()
    registry.register('hanging', {
      healthCheck: () => new Promise(() => {}),
      async execute() { throw new Error('must not execute') },
      verify: () => true,
    })
    const started = Date.now()
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'hanging', authorize, timeoutMs: 30,
    })
    assert.equal(results[0].state, 'timed_out')
    assert.ok(Date.now() - started < 1000, 'pre-exec 阶段也必须被超时中断')
    assert.equal(store.getTaskState(project, 'a').status, 'TIMED_OUT')
  } finally { store.close() }
})

test('P1-B：声明非幂等的 Adapter 即使 shouldRetry 为真也不会自动重复执行', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('non-idempotent')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    let calls = 0
    const registry = new AdapterRegistry()
    registry.register('side-effect', {
      describeCapabilities: () => ({ execute: true, verify: true, idempotency: false }),
      async execute() { calls += 1; throw Object.assign(new Error('temporary network error'), { code: 'TRANSIENT' }) },
      verify: () => true,
    })
    const results = await runReadyTasks({
      store, project, registry, selectAdapter: () => 'side-effect', authorize,
      timeoutMs: 1000, shouldRetry: async () => true, maxAttempts: 3,
    })
    assert.equal(calls, 1)
    assert.equal(results[0].state, 'failed')
    assert.equal(store.listTaskSummaries(project, ['a'])[0].attempts, 1)
  } finally { store.close() }
})
