import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createDefaultDshReaAuthorizer, createDshReaProvider, createDshReaWorkbenchProvider,
} from '../../src/adapters/dsh-rea.js'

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

test('workbench auto provider resolves the calling Agent per invocation and routes allowed MCP tools', async () => {
  const agent = { id: 'real-agent' }, calls = []
  const tools = {
    get(name, scope) { return scope === agent ? { name } : undefined },
    async execute({ agent: scope, calls: batch, signal }) {
      assert.equal(scope, agent)
      assert.equal(signal.aborted, false)
      const call = batch[0]
      calls.push(call)
      return { results: [{ callId: call.id, result: {
        isError: false, value: { tool: call.name, args: JSON.parse(call.arguments) },
      } }] }
    },
  }
  const provider = createDshReaWorkbenchProvider({
    tools, agentFor: (context) => context?.agent, authorize: () => true,
  })
  assert.equal(provider.id, 'rea-workbench')
  assert.deepEqual(new Set(provider.capabilities), new Set([
    'function-analysis', 'reference-analysis', 'call-graph', 'deep-coverage', 'feature-trace', 'runtime-analysis',
  ]))
  const health = await provider.healthCheck({ context: { agent } })
  assert.equal(health.length, 6)
  assert.ok(health.every((entry) => entry.available === true))
  assert.equal(provider.healthCheck({ context: { agent: { id: 'other' } } }).every((entry) => !entry.available), true)

  const result = await provider.analyze('function-analysis', { procedure: 'main' }, {
    context: { agent }, signal: new AbortController().signal,
  })
  assert.equal(calls[0].name, 'mcp__rea__analyze_function')
  assert.deepEqual(JSON.parse(calls[0].arguments), { procedure: 'main' })
  assert.deepEqual(result, { tool: 'mcp__rea__analyze_function', args: { procedure: 'main' } })

  await provider.analyze('call-graph', {
    tool: 'trace_call_path', args: { start: 'a', goal: 'b' },
  }, { context: { agent } })
  assert.equal(calls[1].name, 'mcp__rea__trace_call_path')
  assert.deepEqual(JSON.parse(calls[1].arguments), { start: 'a', goal: 'b' })

  await assert.rejects(provider.analyze('function-analysis', { tool: 'set_bookmark' }, { context: { agent } }),
    /Unsupported REA tool/)
  await assert.rejects(provider.analyze('function-analysis', { procedure: 'main' }, { context: {} }),
    /unavailable in agent scope|Unsupported|Invalid REA/)
  assert.throws(() => createDshReaProvider({
    tools, agentFor: () => agent, authorize: () => true,
    operations: [{
      capability: 'x', tool: 'mcp__rea__xrefs', allowedTools: ['mcp__rea__analyze_function'],
      inputSchema: { type: 'object' }, outputSchema: {},
    }],
  }), /allow-list/)
})

test('default REA authorizer allows bounded local and read-only provider routes only', async () => {
  const authorize = createDefaultDshReaAuthorizer()
  assert.equal(await authorize({ capability: 'triage', providerId: null }), true)
  assert.equal(await authorize({ capability: 'function-analysis', providerId: null, input: {} }), true)
  assert.equal(await authorize({
    capability: 'function-analysis', providerId: 'rea-workbench', input: { tool: 'procedure_pseudo_code' },
  }), true)
  assert.equal(await authorize({
    capability: 'runtime-analysis', providerId: null, input: {},
  }), true, 'default runtime routing uses read-only list_frida_processes')
  assert.equal(await authorize({
    capability: 'function-analysis', providerId: null, input: { tool: 'set_comment' },
  }), false)
  assert.equal(await authorize({
    capability: 'runtime-analysis', providerId: null, input: { tool: 'observe_native_calls' },
  }), false, 'system/runtime execution requires a host-provided reaAuthorizer')
  assert.equal(await authorize({ capability: 'function-analysis', providerId: 'another-provider' }), false)
})
