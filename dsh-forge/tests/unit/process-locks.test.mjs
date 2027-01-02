import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { ProcessWorkspaceLocks } from '../../src/security/process-locks.js'
import { ForgeStore } from '../../src/core/durable-store.js'
import { AdapterRegistry, runReadyTasks } from '../../src/orchestration/runtime.js'

test('shared SQLite serializes processes and recovers a crashed owner', { timeout: 10000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-process-lock-'))
  const path = join(dir, 'locks.db')
  const locks = new ProcessWorkspaceLocks(path, { leaseMs: 600, pollMs: 20 })
  const child = fork(new URL('../fixtures/lock-worker.mjs', import.meta.url), [path], { execArgv: [] })
  try {
    const [message] = await once(child, 'message')
    assert.equal(message.fence, 1)
    const controller = new AbortController()
    const waiting = locks.acquire('project', { signal: controller.signal })
    await delay(100)
    controller.abort()
    await assert.rejects(waiting, /abort/i)
    const exited = once(child, 'exit')
    child.kill()
    await exited
    const next = await locks.acquire('project')
    assert.ok(next.fence > message.fence)
    assert.deepEqual(locks.snapshot().locked, ['project'])
    next.release()
    assert.deepEqual(locks.snapshot().locked, [])
  } finally {
    child.kill()
    locks.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('closing a lock owner signals its active writers', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-lock-close-'))
  const locks = new ProcessWorkspaceLocks(join(dir, 'locks.db'))
  try {
    const lease = await locks.acquire('project')
    locks.close()
    assert.equal(lease.signal.aborted, true)
    assert.equal(lease.released, true)
    await assert.rejects(locks.acquire('project'))
  } finally { locks.close(); await rm(dir, { recursive: true, force: true }) }
})

test('expired leases signal their owner and cannot release a newer fence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-lock-fence-'))
  const path = join(dir, 'locks.db')
  const locks = new ProcessWorkspaceLocks(path, { leaseMs: 300, pollMs: 10 })
  const db = new DatabaseSync(path)
  try {
    const first = await locks.acquire('project')
    db.exec("UPDATE workspace_locks SET expires=0 WHERE key='project'")
    const second = await locks.acquire('project')
    await delay(180)
    assert.equal(first.signal.aborted, true)
    first.release()
    assert.deepEqual(locks.snapshot().locked, ['project'])
    assert.ok(second.fence > first.fence)
    second.release()
  } finally { db.close(); locks.close(); await rm(dir, { recursive: true, force: true }) }
})

test('four independent writers serialize a shared counter', { timeout: 30000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-lock-stress-'))
  const path = join(dir, 'locks.db'), counter = join(dir, 'counter')
  const locks = new ProcessWorkspaceLocks(path)
  const children = []
  try {
    await writeFile(counter, '0')
    const exits = Array.from({ length: 4 }, () => {
      const child = fork(new URL('../fixtures/lock-counter.mjs', import.meta.url), [path, counter], { execArgv: [] })
      children.push(child)
      return once(child, 'exit').then(([code]) => assert.equal(code, 0))
    })
    await Promise.all(exits)
    assert.equal(await readFile(counter, 'utf8'), '80')
  } finally {
    for (const child of children) child.kill()
    locks.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('runtime pauses and requests cancellation when a workspace lease is lost', async () => {
  const store = new ForgeStore(':memory:')
  const controller = new AbortController()
  let cancelled = false
  const registry = new AdapterRegistry()
  registry.register('writer', {
    execute(_task, { execution }) {
      assert.equal(execution.workspaceFence, 7)
      setTimeout(() => controller.abort(new Error('Workspace lock lease lost')), 10)
      return new Promise(() => {})
    },
    cancel() { cancelled = true; return { confirmed: false } },
    verify: () => true,
  })
  try {
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'build', title: 'build', stage: 'build' }])
    const results = await runReadyTasks({ store, project, registry, selectAdapter: () => 'writer',
      authorize: () => true, timeoutMs: 5000, cancelGraceMs: 100,
      prepareTask: task => ({ ...task, stage: 'build' }),
      workspaceLocks: { acquire: async () => ({ fence: 7, signal: controller.signal, release() {} }) },
    })
    assert.equal(cancelled, true)
    assert.equal(results[0].state, 'paused')
    assert.equal(store.getTaskState(project, 'build').status, 'PAUSED')
  } finally { store.close() }
})
