import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ForgeStore } from '../../src/core/durable-store.js'
import { AdapterRegistry, runReadyTasks, createPolicyAuthorizer } from '../../src/orchestration/runtime.js'
import { grantApproval } from '../../src/security/policy.js'

test('persisted tasks, artifacts and checkpoints survive reopening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-test-'))
  const path = join(dir, 'forge.db')
  let store = new ForgeStore(path)
  try {
    const project = store.createProject('demo')
    store.addTasks(project, [{ id: 'a', title: 'study' }, { id: 'b', title: 'build', dependencies: ['a'] }])
    const first = store.claim(project)
    assert.equal(first.id, 'a')
    assert.equal(store.claim(project), null)
    assert.throws(() => store.finish(project, 'a', 'wrong', true), /lease/)
    store.finish(project, 'a', first.token, true)
    const digest = store.putArtifact(project, 'hello')
    assert.equal(store.putArtifact(project, 'hello'), digest)
    const checkpoint = store.checkpoint(project)
    store.close(); store = null
    store = new ForgeStore(path)
    assert.deepEqual(store.loadCheckpoint(project, checkpoint.id), JSON.parse(JSON.stringify(checkpoint)))
    assert.equal(store.claim(project).id, 'b')
    assert.equal(checkpoint.snapshot.artifacts.length, 1)
    assert.equal(checkpoint.snapshot.tasks[0].state, 'succeeded')
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('invalid DAG batch is rolled back and cross-project dependencies are denied', () => {
  const store = new ForgeStore(':memory:')
  try {
    const p = store.createProject('one'), q = store.createProject('two')
    store.addTasks(q, [{ id: 'other', title: 'other' }])
    assert.throws(() => store.addTasks(p, [{ id: 'a', title: 'a', dependencies: ['b'] },
      { id: 'b', title: 'b', dependencies: ['a'] }]), /cycle/)
    assert.throws(() => store.addTasks(p, [{ id: 'a', title: 'a', dependencies: ['other'] }]), /cross-project/)
    assert.equal(store.claim(p), null)
    store.addTasks(p, [{ id: 'a', title: 'a' }])
  } finally { store.close() }
})

test('runtime verifies results and blocks dependent tasks on failure', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('runtime')
    store.addTasks(project, [{ id: 'a', title: 'a' }, { id: 'b', title: 'b', dependencies: ['a'] },
      { id: 'c', title: 'c' }])
    const registry = new AdapterRegistry()
    registry.register('test', { execute: async task => ({ id: task.id }), verify: output => output.id !== 'a' })
    const results = await runReadyTasks({ store, project, registry, selectAdapter: () => 'test', authorize: () => true })
    assert.deepEqual(results.map(r => [r.id, r.state]).sort(), [['a', 'failed'], ['c', 'succeeded']])
    assert.equal(store.claim(project), null)
    assert.throws(() => registry.get('missing'), /Unregistered/)
  } finally { store.close() }
})

test('authorization denial prevents adapter execution', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('policy')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const registry = new AdapterRegistry()
    let called = false
    registry.register('test', { execute: () => { called = true }, verify: () => true })
    const options = { store, project, registry, selectAdapter: () => 'test' }
    await assert.rejects(runReadyTasks(options), /authorization/)
    const results = await runReadyTasks({ ...options, authorize: () => false })
    assert.equal(called, false)
    assert.equal(results[0].state, 'failed')
  } finally { store.close() }
})

test('policy authorizer binds approval to a specific attempt and adapter', async () => {
  const scope = { project: 'p', taskId: 'a', adapterName: 'test', attempt: 1 }
  const { approval } = grantApproval({ action: 'adapter.execute', scope, actor: 'test' })
  const authorize = createPolicyAuthorizer(() => approval)
  const input = { project: 'p', task: { id: 'a', attempt: 1 }, adapterName: 'test' }
  assert.equal(await authorize(input), true)
  assert.equal(await authorize({ ...input, adapterName: 'other' }), false)
  assert.equal(await authorize({ ...input, task: { id: 'a', attempt: 2 } }), false)
  assert.equal(await createPolicyAuthorizer()(input), false)
})

test('expired leases can be recovered and old tokens cannot finish', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('recovery')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const first = store.claim(project)
    store.db.prepare('UPDATE tasks SET lease_until=0 WHERE id=?').run('a')
    assert.deepEqual(store.recoverExpired(project), ['a'])
    const second = store.claim(project)
    assert.equal(second.attempt, 2)
    assert.throws(() => store.finish(project, 'a', first.token, true), /lease/)
    store.finish(project, 'a', second.token, true)
  } finally { store.close() }
})

test('pause, resume, retry and cancel preserve state history and revoke leases', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('lifecycle')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const first = store.claim(project)
    assert.equal(store.pause(project, 'a', first.token).status, 'PAUSED')
    assert.throws(() => store.finish(project, 'a', first.token, true), /lease/)
    store.requeue(project, 'a')
    const second = store.claim(project)
    assert.notEqual(second.runId, first.runId)
    store.finish(project, 'a', second.token, false)
    assert.throws(() => store.requeue(project, 'a', 2), /budget/)
    store.requeue(project, 'a', 3)
    const third = store.claim(project)
    assert.equal(store.cancel(project, 'a').status, 'CANCELLED')
    assert.throws(() => store.finish(project, 'a', third.token, true), /lease/)
    assert.equal(store.getTaskState(project, 'a').runs.length, 3)
    assert.equal(store.claim(project), null)
  } finally { store.close() }
})

test('completion atomically registers outputs and exposes only direct project dependencies', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('p'), other = store.createProject('other')
    store.addTasks(project, [{ id: 'a', title: 'a' }, { id: 'b', title: 'b', dependencies: ['a'] }])
    const task = store.claim(project)
    assert.ok(store.heartbeat(project, 'a', task.token) > Date.now())
    assert.throws(() => store.heartbeat(project, 'a', 'invalid'), /lease/)
    assert.throws(() => store.complete(project, 'a', 'invalid', 'discarded'), /lease/)
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM artifacts').get().n, 0)
    const hash = store.complete(project, 'a', task.token, '{"ok":true}')
    const outputs = store.getDependencyResults(project, 'b')
    assert.equal(outputs[0].hash, hash)
    assert.equal(outputs[0].content.toString(), '{"ok":true}')
    assert.throws(() => store.getDependencyResults(other, 'b'), /Unknown task/)
  } finally { store.close() }
})
