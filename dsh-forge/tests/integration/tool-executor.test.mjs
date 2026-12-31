import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { ToolExecutor } from '../../src/adapters/executor.js'

test('tool registry enforces authorization, schema, health and audit', async () => {
  const events = []
  const executor = new ToolExecutor({ authorize: ({ scope }) => scope === 'project', audit: event => events.push(event) })
  executor.register({ id: 'test', version: '1', healthCheck: () => true, operations: {
    inspect: { validateInput: input => typeof input?.value === 'number',
      validateOutput: output => typeof output?.value === 'number', execute: input => ({ value: input.value }) },
  } })
  assert.equal((await executor.describe('test')).healthy, true)
  await assert.rejects(executor.execute({ id: 'test', operation: 'inspect', input: { value: 1 }, scope: 'other' }), /denied/)
  await assert.rejects(executor.execute({ id: 'test', operation: 'inspect', input: {}, scope: 'project' }), /denied/)
  assert.deepEqual(await executor.execute({ id: 'test', operation: 'inspect', input: { value: 2 }, scope: 'project' }), { value: 2 })
  assert.deepEqual(events.map(e => e.event), ['start', 'succeeded'])
  executor.unregister('test')
  await assert.rejects(executor.describe('test'), /Unknown/)
})

test('timed-out work retains its slot until it actually settles', async () => {
  const executor = new ToolExecutor({ authorize: () => true, audit() {} })
  executor.register({ id: 'slow', version: '1', healthCheck: () => true, operations: {
    run: { validateInput: () => true, validateOutput: () => true,
      async execute() { await delay(80); return { ok: true } } },
  } })
  const request = { id: 'slow', operation: 'run', input: {}, timeoutMs: 10 }
  await assert.rejects(executor.execute(request), /timed out/)
  await assert.rejects(executor.execute(request), /concurrency/)
  assert.throws(() => executor.unregister('slow'), /active/)
  await delay(100)
  executor.unregister('slow')
})
