import test from 'node:test'
import assert from 'node:assert/strict'
import { createDshReaProvider } from '../../src/adapters/dsh-rea.js'

test('REA bridge uses the scoped tool registry and checks authorization and schemas', async () => {
  const agent = {}, calls = []
  const tools = { async execute({ agent: scope, calls: batch }) {
    assert.equal(scope, agent)
    const call = batch[0]
    calls.push(call)
    return { results: [{ callId: call.id, result: { isError: false, value: JSON.parse(call.arguments) } }] }
  }, get(name, scope) {
    assert.equal(scope, agent)
    if (name === 'mcp__rea__overview') return { name }
  } }
  const operations = [{ capability: 'overview', tool: 'mcp__rea__overview',
    validateInput: input => typeof input?.name === 'string',
    validateOutput: output => typeof output?.name === 'string' },
  { capability: 'schema', tool: 'mcp__rea__overview',
    inputSchema: { type: 'object', required: ['name', 'value'],
      properties: { name: { type: 'string' }, value: { type: 'integer', minimum: 1 } } },
    outputSchema: { type: 'object', required: ['name', 'value'],
      properties: { name: { type: 'string' }, value: { type: 'integer', minimum: 1 } } } }]
  const denied = createDshReaProvider({ tools, agent, operations, authorize: () => false })
  await assert.rejects(denied.analyze('overview', { name: 'sample' }), /denied/)
  assert.equal(calls.length, 0)
  const provider = createDshReaProvider({ tools, agent, operations, authorize: () => true })
  assert.equal(provider.healthCheck()[0].available, true)
  await assert.rejects(provider.analyze('overview', {}), /input/)
  assert.deepEqual(await provider.analyze('overview', { name: 'sample' }), { name: 'sample' })
  assert.equal(calls[0].name, 'mcp__rea__overview')
  await assert.rejects(provider.analyze('schema', { name: 'sample', value: 0 }), /input/)
  assert.deepEqual(await provider.analyze('schema', { name: 'sample', value: 2 }), { name: 'sample', value: 2 })
})
