/**
 * Real DSH plugin-entry smoke test.
 *
 * Run after installing tests/real-dsh dependencies:
 *   npm ci --ignore-scripts --prefix tests/real-dsh
 *   node tests/real-dsh/plugin-smoke.mjs
 *
 * It loads the actual Cordis / ToolsService / dsh-scope packages, mounts
 * dsh-forge through apply(), dispatches the registered tools through the real
 * ToolsService pipeline, and uses a local adapter plus a host approval stub.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { Context, Service } from '@deepseek-ai/cordis'
import { ToolsService } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { bindScopeParent, createScope } from '@deepseek-ai/dsh-scope'
import { apply } from '../../index.js'
import { createDshNativeAdapter } from '../../src/orchestration/dsh-native.js'

class SystemPrompt extends Service {
  constructor(ctx) { super(ctx, 'systemPrompt') }
  tools(callback) { this.callback = callback }
  section() { return () => {} }
}

const dir = mkdtempSync(path.join(tmpdir(), 'forge-dsh-real-'))
process.env.DSH_HOME = dir
const dbPath = path.join(dir, 'forge.db')
const root = new Context()
try {
  await root.plugin(SystemPrompt)
  await root.plugin(ToolsService)
  root.tools.setRoot(new NativeToolRegistry())

  const approvalRequests = []
  root.provide('approval', {
    async request(request) {
      approvalRequests.push({ toolName: request.toolName, callId: request.callId, reason: request.reason })
      return 'allowed-once'
    },
  })

  const plugin = await root.plugin({
    name: 'dsh-forge-real-smoke',
    inject: ['tools'],
    apply: (ctx) => apply(ctx, { dbPath, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' }),
  })
  const service = root.get('dshForge')
  assert.ok(service, 'dshForge service registered in real Cordis')
  assert.equal(typeof service.plan, 'function')
  const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.engines?.dsh, '^0.4.1-alpha.1', 'plugin must pin the verified DSH compatibility range')

  const toolNames = root.tools.getAll().map((tool) => tool.name)
  for (const name of ['forge', 'forge_plan', 'forge_run', 'forge_status', 'forge_approve', 'forge_cancel',
    'forge_report', 'forge_knowledge', 'forge_ui', 'forge_rea', 'forge_craft_gate']) {
    assert.ok(toolNames.includes(name), `missing tool ${name}: ${toolNames.join(',')}`)
  }
  assert.equal(existsSync(dbPath), false, 'loading the plugin must not open the database')

  const executed = []
  assert.equal(service.registerAdapter('test', {
    async execute(task) {
      executed.push(task.id)
      await new Promise((resolve) => setTimeout(resolve, 2))
      return { taskId: task.id }
    },
    verify: (output, task) => output?.taskId === task.id,
  }).ok, true)

  const presetKey = {}
  const presetScope = createScope(root, presetKey)
  const unsafeKey = {}
  await root.plugin({ name: 'permission-fixture', inject: ['tools'], apply(ctx) {
    for (const [key, names] of [[presetKey, ['scope_test_read']], [unsafeKey, ['scope_test_read', 'scope_test_write']]]) {
      const scope = createScope(ctx, key)
      for (const name of names) scope.ctx.tools.register({
        name, description: 'Scoped permission test', parameters: { type: 'object', properties: {} },
        output: { schema: { type: 'object' }, render: () => [] }, async execute() { return {} },
      })
      ctx.effect(() => () => scope.dispose())
    }
  } })
  const verifyScope = key => {
    const names = root.tools.getAll(key).map(tool => tool.name)
    return names.includes('scope_test_read') && !names.includes('scope_test_write')
  }
  assert.equal(verifyScope(presetKey), true)
  assert.equal(verifyScope(unsafeKey), false)
  const native = createDshNativeAdapter({
    subagents: { getProvider: () => ({ capabilities: { agentPreset: true } }),
      startActivation: async () => { throw new Error('must not activate') } },
    rolePresets: { research: 'unsafe' }, verifyRolePreset: () => verifyScope(unsafeKey),
  })
  await assert.rejects(native.execute({ id: 'r', role: 'research', stage: 'triage', title: 'test' },
    { context: { parentAgent: {} } }), { code: 'ROLE_PERMISSIONS_UNVERIFIED' })
  const agent = { id: 'forge-smoke-agent' }
  bindScopeParent(agent, presetKey)
  const agentScope = createScope(root, agent)
  agent.ctx = agentScope.ctx
  let sequence = 0
  const dispatch = async (name, args) => {
    const callId = `smoke-${++sequence}`
    const batch = await root.tools.execute({
      calls: [{ id: callId, name, arguments: JSON.stringify(args) }],
      signal: new AbortController().signal,
      agent,
    })
    const item = batch.results?.find((row) => row.callId === callId) ?? batch.results?.[0]
    return item?.result
  }
  const resultValue = (result) => {
    if (result?.value !== undefined) return result.value
    const text = result?.content?.map((part) => part.text).filter((part) => typeof part === 'string').join('')
    return text ? JSON.parse(text) : undefined
  }

  root.tools.register({
    name: 'mcp__rea__analyze_function', description: 'Local REA MCP compatibility fixture',
    parameters: { type: 'object', properties: { procedure: { type: 'string' } } },
    output: {
      schema: { type: 'object', properties: {
        tool: { type: 'string' }, procedure: { type: 'string' },
      }, required: ['tool', 'procedure'] },
      render: () => [],
    },
    async execute(args) { return { tool: 'analyze_function', procedure: args.procedure } },
  })
  const reaMatrixResult = await dispatch('forge_rea', { action: 'capabilities' })
  assert.equal(reaMatrixResult.isError, false, JSON.stringify(reaMatrixResult))
  const reaMatrix = resultValue(reaMatrixResult)
  assert.equal(reaMatrix.ok, true, JSON.stringify(reaMatrix))
  const functionEntry = reaMatrix.capabilities.find((entry) => entry.id === 'function-analysis')
  assert.ok(functionEntry.providers.includes('rea-workbench'), JSON.stringify(functionEntry))
  assert.equal(functionEntry.available, true, JSON.stringify(functionEntry))
  assert.equal(functionEntry.provider_health[0].available, true)
  const reaAnalyzeResult = await dispatch('forge_rea', {
    action: 'analyze', capability: 'function-analysis', input: { procedure: 'main' },
  })
  assert.equal(reaAnalyzeResult.isError, false, JSON.stringify(reaAnalyzeResult))
  const reaAnalyze = resultValue(reaAnalyzeResult)
  assert.equal(reaAnalyze.ok, true, JSON.stringify(reaAnalyze))
  assert.equal(reaAnalyze.source, 'provider')
  assert.equal(reaAnalyze.providerId, 'rea-workbench')
  assert.deepEqual(reaAnalyze.result, { tool: 'analyze_function', procedure: 'main' })

  const legacy = await dispatch('forge', { action: 'schema' })
  assert.equal(legacy.isError, false, JSON.stringify(legacy))
  assert.equal(resultValue(legacy).schema_version, '1.0')

  const planResult = await dispatch('forge_plan', {
    goal: 'Real DSH tool entry smoke',
    mode: 'hybrid',
    constraints: ['bounded'],
    acceptance: ['workflow runs through DSH tools'],
  })
  assert.equal(planResult.isError, false, JSON.stringify(planResult))
  const plan = resultValue(planResult)
  assert.equal(plan.ok, true, JSON.stringify(plan))
  assert.equal(plan.workflowId, plan.planId)
  assert.equal(plan.taskCount, 9)

  const approveResult = await dispatch('forge_approve', { workflowId: plan.workflowId })
  assert.equal(approveResult.isError, false, JSON.stringify(approveResult))
  const approval = resultValue(approveResult)
  assert.equal(approval.ok, true, JSON.stringify(approval))
  assert.equal(approval.approvedCount, plan.taskCount)
  assert.equal(approvalRequests.length, 1, 'tools/pre-execute ask must reach the host approval service')
  assert.equal(approvalRequests[0].toolName, 'forge_approve')

  const runResult = await dispatch('forge_run', { workflowId: plan.workflowId })
  assert.equal(runResult.isError, false, JSON.stringify(runResult))
  assert.equal(resultValue(runResult).started, true)
  const final = await service.waitFor(plan.workflowId)
  assert.equal(final.ok, true, JSON.stringify(final))
  assert.equal(final.status, 'completed', JSON.stringify(final))
  assert.equal(final.counts.SUCCEEDED, plan.taskCount)
  assert.deepEqual(executed, plan.tasks.map((task) => task.id))

  const statusResult = await dispatch('forge_status', { workflowId: plan.workflowId })
  assert.equal(statusResult.isError, false, JSON.stringify(statusResult))
  const status = resultValue(statusResult)
  assert.equal(status.ok, true, JSON.stringify(status))
  assert.equal(status.status, 'completed')
  assert.equal(status.workflowId, plan.workflowId)

  const reportResult = await dispatch('forge_report', { workflowId: plan.workflowId, format: 'json' })
  assert.equal(reportResult.isError, false, JSON.stringify(reportResult))
  const report = resultValue(reportResult)
  assert.equal(report.ok, true, JSON.stringify(report))
  assert.equal(report.report.status, 'completed')

  const cancelResult = await dispatch('forge_cancel', { workflowId: plan.workflowId })
  assert.equal(cancelResult.isError, false, JSON.stringify(cancelResult))
  const cancel = resultValue(cancelResult)
  assert.equal(cancel.ok, true)
  assert.equal(cancel.requested, false)

  console.log('Real DSH plugin tools, approval gate, runtime, status and report verified')
  await plugin.dispose?.()
} finally {
  try { await root.fiber.dispose() } catch { /* best-effort test cleanup */ }
  rmSync(dir, { recursive: true, force: true })
}
