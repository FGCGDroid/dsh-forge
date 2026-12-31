import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ForgeStore } from '../../src/core/durable-store.js'
import { AdapterRegistry, approvalTaskDigest, createPolicyAuthorizer, runReadyTasks } from '../../src/orchestration/runtime.js'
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

test('approvals persist across restart and are consumed exactly once across store instances', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-approval-'))
  const path = join(dir, 'forge.db')
  let first = new ForgeStore(path)
  let second = null
  try {
    const project = first.createProject('approval-persistence')
    const granted = grantApproval({
      action: 'adapter.execute', scope: { project, taskId: 'a', adapterName: 'test', attempt: 1 },
      actor: 'host', ttlMs: 60000,
    })
    assert.equal(granted.ok, true)
    const saved = first.saveApproval(project, granted.approval)
    assert.equal(saved.digest, granted.approval.digest)
    assert.equal(JSON.stringify(first.listApprovals(project)).includes(granted.approval.nonce), false,
      'raw nonce must not be stored in the database')
    const stored = first.listApprovals(project)
    assert.equal(stored.length, 1)
    assert.equal(stored[0].consumed_at, null)

    // Another connection to the same database sees the pending approval.
    second = new ForgeStore(path)
    const consumed = second.consumeApproval(project, granted.approval.digest)
    assert.equal(consumed.ok, true)
    assert.equal(consumed.approval.digest, granted.approval.digest)
    assert.equal(consumed.approval.scope.taskId, 'a')
    assert.equal(first.consumeApproval(project, granted.approval.digest).reason_code, 'APPROVAL_REPLAYED')
    assert.equal(second.consumeApproval(project, granted.approval.digest).reason_code, 'APPROVAL_REPLAYED')
    assert.notEqual(first.listApprovals(project)[0].consumed_at, null)

    // An expired approval is rejected and does not become permanently valid.
    const expired = grantApproval({
      action: 'adapter.execute', scope: { project, taskId: 'b', adapterName: 'test', attempt: 1 },
      actor: 'host', ttlMs: 1000, now: Date.now() - 5000,
    })
    first.saveApproval(project, expired.approval)
    assert.equal(first.consumeApproval(project, expired.approval.digest).reason_code, 'APPROVAL_EXPIRED')
  } finally {
    second?.close()
    first?.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('artifactDirectory stores artifact content outside SQLite and verifies hash on read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-artifacts-'))
  const path = join(dir, 'forge.db')
  const artifactDirectory = join(dir, 'forge-data', 'artifacts')
  let store = new ForgeStore(path, { artifactDirectory })
  try {
    const project = store.createProject('external-artifacts')
    const digest = store.putArtifact(project, 'external content', 'text/plain')
    const row = store.db.prepare('SELECT length(content) AS bytes FROM artifacts WHERE project_id=? AND hash=?')
      .get(project, digest)
    assert.equal(row.bytes, 0, 'SQLite row must hold only metadata/reference, not the content blob')
    const file = store.db.prepare('SELECT path FROM artifact_files WHERE project_id=? AND hash=?').get(project, digest)
    assert.ok(file.path)
    assert.equal(readFileSync(file.path, 'utf8'), 'external content')
    assert.equal(store.getArtifact(project, digest).content.toString(), 'external content')
    store.close(); store = null
    // Reopening without the option still reads the recorded absolute reference.
    store = new ForgeStore(path)
    assert.equal(store.getArtifact(project, digest).content.toString(), 'external content')
    writeFileSync(file.path, 'tampered')
    assert.throws(() => store.getArtifact(project, digest), /hash mismatch/)
  } finally {
    store?.close()
    rmSync(dir, { recursive: true, force: true })
  }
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
  const approvalTask = { id: 'a', title: 'title', stage: 'build', role: 'developer', dependencies: ['b'], attempt: 1 }
  const scope = {
    project: 'p', taskId: 'a', taskHash: approvalTaskDigest(approvalTask), adapterName: 'test', attempt: 1,
  }
  const { approval } = grantApproval({ action: 'adapter.execute', scope, actor: 'test' })
  const authorize = createPolicyAuthorizer(() => approval)
  const input = { project: 'p', task: approvalTask, adapterName: 'test' }
  assert.equal(await authorize(input), true)
  assert.equal(await authorize({ ...input, adapterName: 'other' }), false)
  assert.equal(await authorize({ ...input, task: { id: 'a', attempt: 2 } }), false)
  assert.equal(await authorize({ ...input, task: { ...approvalTask, title: 'tampered' } }), false)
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
    assert.equal(store.getTaskState(project, 'a').status, 'BLOCKED')
    assert.equal(store.getTaskState(project, 'a').uncertain, true)
    assert.equal(store.claim(project), null, '不确定执行状态不得自动恢复为可领取')
    assert.throws(() => store.finish(project, 'a', first.token, true), /lease/)
    assert.throws(() => store.requeue(project, 'a'), /uncertain|confirm/)
    store.requeue(project, 'a', 3, { confirmStopped: true })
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

test('checkpoints carry revision metadata and reject stale compare-and-swap use', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('checkpoint-cas')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const checkpoint = store.checkpoint(project)
    assert.equal(checkpoint.snapshot.dbVersion, 7)
    assert.equal(typeof checkpoint.snapshot.revision, 'number')
    assert.equal(store.verifyCheckpoint(project, checkpoint.id).currentEventSeq, checkpoint.snapshot.eventSeq)
    store.putArtifact(project, 'newer state')
    assert.throws(() => store.verifyCheckpoint(project, checkpoint.id), /stale/)
  } finally { store.close() }
})

test('retry backoff is persisted as RETRY_WAIT with nextRetryAt and promoted only when due', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('retry-wait')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    const first = store.claim(project)
    store.finish(project, 'a', first.token, false, null, { reason: 'temporary', errorClass: 'transient' })
    store.requeue(project, 'a', 3, { delayMs: 30 })
    const waiting = store.getTaskState(project, 'a')
    assert.equal(waiting.status, 'RETRY_WAIT')
    assert.equal(Number.isSafeInteger(waiting.nextRetryAt), true)
    assert.equal(store.claim(project), null)
    await new Promise((resolve) => setTimeout(resolve, 45))
    const second = store.claim(project)
    assert.ok(second)
    assert.equal(second.attempt, 2)
    assert.equal(store.getTaskState(project, 'a').nextRetryAt, undefined)
  } finally { store.close() }
})

test('events carry stable envelope fields and task budget/lease metadata survives claims', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('event-envelope')
    store.addTasks(project, [{ id: 'a', title: 'a' }], { workflowId: 'wf-envelope', maxAttempts: 2 })
    const claimed = store.claim(project, 60000, undefined, { maxAttempts: 5 })
    const running = store.getTaskState(project, 'a')
    assert.equal(running.maxAttempts, 5)
    assert.equal(typeof running.leaseExpiresAt, 'string')
    assert.throws(
      () => store.finish(project, 'a', claimed.token, true, null, { executionId: 'stale-execution' }),
      /Stale execution id/,
    )
    store.finish(project, 'a', claimed.token, false, null, {
      reason: 'boom', errorClass: 'execution', executionId: claimed.runId,
    })
    const rows = store.db.prepare('SELECT type,payload,created_at FROM events WHERE project_id=? ORDER BY seq').all(project)
      .map((row) => ({ type: row.type, ...JSON.parse(row.payload), created_at: row.created_at }))
    const claimEvent = rows.find((row) => row.type === 'task.claimed')
    const finishEvent = rows.find((row) => row.type === 'task.finished')
    for (const event of [claimEvent, finishEvent]) {
      assert.match(event.eventId, /^[0-9a-f-]{36}$/)
      assert.equal(event.workflowId, 'wf-envelope')
      assert.equal(event.taskId, 'a')
      assert.equal(typeof event.timestamp, 'string')
      assert.equal(event.actor, 'runtime')
    }
    assert.equal(claimEvent.fromState, 'READY')
    assert.equal(claimEvent.toState, 'RUNNING')
    assert.equal(claimEvent.correlationId, claimed.runId)
    assert.equal(finishEvent.fromState, 'RUNNING')
    assert.equal(finishEvent.toState, 'FAILED')
    assert.equal(finishEvent.reason, 'boom')
    assert.equal(finishEvent.correlationId, claimed.runId)
    assert.equal(store.getTaskState(project, 'a').leaseExpiresAt, undefined)
  } finally { store.close() }
})

test('checkpoint restore repairs unversioned drift, skips running leases, and never overwrites newer events', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('checkpoint-restore')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    store.putArtifact(project, 'artifact-version')
    const checkpoint = store.checkpoint(project)
    store.db.prepare('UPDATE tasks SET title=? WHERE project_id=? AND id=?').run('corrupted title', project, 'a')
    const restored = store.restoreCheckpoint(project, checkpoint.id)
    assert.equal(restored.restoredTasks, 1)
    assert.equal(store.listTaskSummaries(project, ['a'])[0].title, 'a')
    assert.throws(() => store.restoreCheckpoint(project, checkpoint.id), /stale/)
    const claim = store.claim(project)
    assert.ok(claim)
    const second = store.checkpoint(project)
    assert.equal(store.restoreCheckpoint(project, second.id).skippedRunning, 1)
    assert.equal(store.getTaskState(project, 'a').status, 'RUNNING')
  } finally { store.close() }
})
