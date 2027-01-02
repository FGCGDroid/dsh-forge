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
    'schema-only': {
      inputSchema: { type: 'object', required: ['value'], properties: { value: { type: 'integer', minimum: 1 } }, additionalProperties: false },
      outputSchema: { type: 'object', required: ['value'], properties: { value: { type: 'integer', minimum: 1 } }, additionalProperties: false },
      execute: input => ({ value: input.value }),
    },
    'bad-output-schema': {
      inputSchema: { type: 'object' },
      outputSchema: { type: 'object', required: ['value'], properties: { value: { type: 'integer', minimum: 1 } } },
      execute: () => ({ value: 0 }),
    },
  } })
  assert.equal((await executor.describe('test')).healthy, true)
  await assert.rejects(executor.execute({ id: 'test', operation: 'inspect', input: { value: 1 }, scope: 'other' }), /denied/)
  await assert.rejects(executor.execute({ id: 'test', operation: 'inspect', input: {}, scope: 'project' }), /denied/)
  assert.deepEqual(await executor.execute({ id: 'test', operation: 'inspect', input: { value: 2 }, scope: 'project' }), { value: 2 })
  assert.deepEqual(events.map(e => e.event), ['start', 'succeeded'])
  await assert.rejects(executor.execute({ id: 'test', operation: 'schema-only', input: { value: 0 }, scope: 'project' }), /denied/)
  await assert.rejects(executor.execute({ id: 'test', operation: 'schema-only', input: { value: 1, extra: true }, scope: 'project' }), /denied/)
  assert.deepEqual(await executor.execute({ id: 'test', operation: 'schema-only', input: { value: 3 }, scope: 'project' }), { value: 3 })
  await assert.rejects(executor.execute({ id: 'test', operation: 'bad-output-schema', input: {}, scope: 'project' }), /Invalid tool output/)
  assert.equal(events.at(-1).event, 'failed', '输出 Schema 失败必须记入审计')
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
