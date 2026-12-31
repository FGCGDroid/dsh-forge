import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { AgentRegistry } from '@deepseek-ai/dsh-agent'
import { AgentLoop } from '@deepseek-ai/dsh-agent-loop'
import { SessionDataService, ArraySessionData } from '@deepseek-ai/dsh-session-data'
import { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection'
import { SessionStore } from '@deepseek-ai/dsh-session-store'
import { SystemPrompt } from '@deepseek-ai/dsh-system-prompt'
import { ToolsService } from '@deepseek-ai/dsh-tools'
import { createDshAgentExecutor } from '../../src/orchestration/dsh-agent.js'
import { createDshReaProvider } from '../../src/adapters/dsh-rea.js'
import { ForgeStore } from '../../src/core/durable-store.js'
import { planGoal, submitPlan } from '../../src/orchestration/planner.js'
import { runDshPlan } from '../../src/orchestration/dsh-workflow.js'

class MemoryData extends SessionDataService {
  async createData(header) {
    return new ArraySessionData({ header, events: [], inheritedEventCount: 0 }, this)
  }
}

const ctx = new Context()
try {
  for (const plugin of [MemoryData, SessionProjectionRegistry, SessionStore, AgentRegistry, SystemPrompt, ToolsService]) {
    await ctx.plugin(plugin)
  }
  // The local registry and stream keep this test independent of credentials and external services.
  let source
  ctx.tools.setRoot({
    get(name, scope) { return source?.get(name, scope) },
    getAll(scope) { return source?.getAll(scope) ?? [] },
    include(registry) { source = registry; return () => { source = undefined } },
  })
  await ctx.plugin({ name: 'test-llm', apply(ctx) { ctx.provide('llm', {
    async prepareCall(config) {
      return { config, async *stream() {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'Compatibility OK' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Compatibility OK' } }
        yield { type: 'finish', reason: 'stop' }
      } }
    },
  }) } })
  await ctx.plugin(AgentLoop)
  const executor = createDshAgentExecutor({
    agents: ctx.agents,
    agentOptions: { provider: 'test', model: 'test' },
    configureAgent(scoped) {
      for (const name of ['mcp__rea__overview', 'mcp__rea__denied']) {
        scoped.tools.register({
          name, description: 'Local compatibility test', parameters: { type: 'object', properties: {} },
          output: { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] }, render: () => [] },
          async execute() { return { ok: true } },
        })
      }
      scoped.tools.guard(exec => exec.name === 'mcp__rea__denied' ? 'Denied by test guard' : undefined)
    },
    async collectResult({ agent }) {
      assert.ok(agent.session.ownEvents().some(event => event.type === 'turn/end' && event.data.reason.kind === 'completed'))
      const provider = createDshReaProvider({
        tools: ctx.tools, agent, authorize: () => true,
        operations: ['overview', 'denied'].map(name => ({
          capability: name, tool: 'mcp__rea__' + name,
          validateInput: () => true, validateOutput: value => value?.ok === true,
        })),
      })
      assert.deepEqual(await provider.analyze('overview', {}), { ok: true })
      await assert.rejects(provider.analyze('denied', {}), /execution failed/)
      return agent.session.deriveMessages().find(message => message.role === 'assistant')?.content
    },
    verifyResult: result => result?.some(block => block.type === 'text' && block.text === 'Compatibility OK'),
  })
  const result = await executor.execute({ title: 'Check compatibility' })
  assert.equal(await executor.verify(result), true)
  assert.equal(ctx.agents.list().length, 0)
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('compatibility')
    const plan = planGoal({ goal: 'Local test', mode: 'hybrid', acceptance: ['Check output'] })
    submitPlan(store, project, plan)
    let handoffs = 0
    const runs = await runDshPlan({
      store, project, plan, agents: ctx.agents, agentOptions: { provider: 'test', model: 'test' },
      configureAgent() {},
      prepareInput({ dependencies }) {
        handoffs += dependencies.length
        return JSON.stringify(dependencies.map(d => ({ hash: d.hash })))
      },
      collectResult: ({ agent }) => agent.session.deriveMessages().find(m => m.role === 'assistant')?.content,
      verifyResult: output => output?.some(block => block.text === 'Compatibility OK'),
      authorize: () => true,
    })
    assert.equal(runs.length, plan.tasks.length)
    assert.ok(runs.every(run => run.state === 'succeeded'), JSON.stringify(runs))
    assert.ok(handoffs > 0)
    assert.equal(ctx.agents.list().length, 0)
  } finally { store.close() }
  console.log('Real DSH agent lifecycle and result verified')
} finally {
  await ctx.fiber.dispose()
}
