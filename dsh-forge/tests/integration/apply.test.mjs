/**
 * apply() 的集成测试：本包作为 Host 插件被挂载时，**必须真的把工具注册上去**。
 *
 * 这个测试是为了锁住 1.0.0/1.0.1 的真实缺陷：
 * patch 只插了预设行、没插 `- id: dsh-forge-host / name: dsh-forge`，
 * 于是预设能显示、`forge` 工具永远不存在。单测 toolDefinition() 是过的，
 * 因为问题不在工具定义，而在**挂载**。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  AUX_TOOL_NAMES, BUILTIN_CRAFT_TOOL_NAMES, ORCHESTRATION_TOOL_NAMES, PRESET_ID, TOOL_NAME, apply, describe,
} from '../../index.js'

/** 最小 ctx 桩：记录 provide / tools.register / effect / logger 调用 */
function fakeCtx() {
  const calls = { provided: [], registered: [], effects: 0, logs: [], listeners: [], cleanups: [] }
  return {
    calls,
    ctx: {
      provide(name, value) { calls.provided.push([name, value]) },
      tools: {
        register(definition) {
          calls.registered.push(definition)
          return () => {}
        },
      },
      effect(fn) {
        calls.effects += 1
        const dispose = fn()
        if (typeof dispose === 'function') calls.cleanups.push(dispose)
        return typeof dispose === 'function' ? dispose : () => {}
      },
      on(event, handler, options) {
        calls.listeners.push({ event, handler, options })
        return () => {}
      },
      get(key) { calls.logs.push(['get', key]); return undefined },
      logger: { info: (...args) => calls.logs.push(args) },
    },
  }
}

test('apply() 注册 forge、统一 Runtime 编排工具与内置 Craft 引擎工具（不是只 provide 服务）', () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)

  assert.equal(calls.registered.length, 1 + ORCHESTRATION_TOOL_NAMES.length + AUX_TOOL_NAMES.length + BUILTIN_CRAFT_TOOL_NAMES.length)
  assert.deepEqual(calls.registered.map((tool) => tool.name),
    [TOOL_NAME, ...ORCHESTRATION_TOOL_NAMES, ...AUX_TOOL_NAMES, ...BUILTIN_CRAFT_TOOL_NAMES])
  const tool = calls.registered[0]
  assert.equal(tool.name, TOOL_NAME)
  assert.equal(tool.parameters.required[0], 'action')
  assert.equal(typeof tool.execute, 'function')
  for (const definition of calls.registered.slice(1)) {
    assert.equal(definition.parameters.type, 'object')
    assert.equal(definition.parameters.additionalProperties, false)
    assert.equal(typeof definition.execute, 'function')
  }
})

test('内置 Craft 引擎可关闭，且 forge_craft_* 工具真正可执行', async () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx, { builtinCraftTools: false })
  assert.equal(calls.registered.length, 1 + ORCHESTRATION_TOOL_NAMES.length + AUX_TOOL_NAMES.length)
  assert.equal(calls.registered.some((tool) => tool.name.startsWith('forge_craft_')), false)

  const { ctx: ctx2, calls: calls2 } = fakeCtx()
  apply(ctx2)
  const gate = calls2.registered.find((tool) => tool.name === 'forge_craft_gate')
  assert.ok(gate)
  const dir = await mkdtemp(join(tmpdir(), 'forge-builtin-craft-'))
  try {
    const result = await gate.execute({ path: dir, action: 'evaluate' })
    assert.equal(result.passed, false)
    assert.equal(result.gates.length, 5)
    assert.ok(result.failed.includes('G1'))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('apply() 只 provide 一次 dshForge 服务且声明预设 id / 编排入口', () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)

  assert.equal(calls.provided.length, 1)
  const [serviceName, value] = calls.provided[0]
  assert.equal(serviceName, 'dshForge')
  assert.equal(value.preset, PRESET_ID)
  assert.deepEqual(value.optional_products, ['dsh-rea-workbench', 'dsh-craft-anything-mode'])
  for (const method of ['plan', 'run', 'status', 'cancel', 'approve', 'report', 'registerAdapter', 'shutdown']) {
    assert.equal(typeof value[method], 'function', `dshForge.${method}`)
  }
})

test('apply() 用单个 effect 包裹工具注册与服务生命周期（可被宿主回收）', () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)
  assert.equal(calls.effects, 1, '注册必须放在 ctx.effect 里，否则卸载后工具残留')
})

test('apply() 在 DSH tools/pre-execute 上只要求用户确认 forge_approve', async () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)
  const listener = calls.listeners.find((item) => item.event === 'tools/pre-execute')
  assert.ok(listener, '应注册 tools/pre-execute 监听')
  const asked = await listener.handler({ name: 'forge_approve' }, () => Promise.resolve({ kind: 'allow' }))
  assert.equal(asked.kind, 'ask')
  assert.match(asked.reason, /approval/i)
  const other = await listener.handler({ name: 'other_tool' }, () => Promise.resolve({ kind: 'allow' }))
  assert.deepEqual(other, { kind: 'allow' })
})

test('注册的工具真的能执行（省得注册了个空壳）', async () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)

  const result = await calls.registered[0].execute({ action: 'schema' })
  assert.equal(result.ok, true)
  assert.equal(result.schema_version, '1.0')
  assert.equal(result.evidence_statuses.length, 4)
})

test('编排工具在参数缺失时于 schema/服务层被拒，不打开数据库', async () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx, { dbPath: ':memory:' })
  const planTool = calls.registered.find((tool) => tool.name === 'forge_plan')
  const result = await planTool.execute({ mode: 'hybrid' })
  assert.equal(result.ok, false)
  assert.equal(result.error_code, 'INVALID_ARGUMENTS')
})

test('describe() 与实际注册的能力一致', () => {
  const info = describe()
  assert.equal(info.name, 'dsh-forge')
  assert.equal(info.preset, PRESET_ID)
  assert.match(info.note, /DSH 原生子智能体/)
  assert.match(info.note, /不内置或自动启动外部应用/)
  assert.deepEqual(info.tools, [TOOL_NAME, ...ORCHESTRATION_TOOL_NAMES, ...AUX_TOOL_NAMES])
})

test('apply() 自动发现当前 Agent 的 REA MCP 工具并让 forge_rea 真正走提供器', async () => {
  const { ctx, calls } = fakeCtx()
  const agent = { id: 'rea-auto-agent' }
  const dispatched = []
  ctx.tools.get = (name, scope) => scope === agent && name === 'mcp__rea__analyze_function'
    ? { name } : undefined
  ctx.tools.execute = async ({ agent: scope, calls: batch }) => {
    assert.equal(scope, agent)
    const call = batch[0]
    dispatched.push(call)
    return { results: [{ callId: call.id, result: {
      isError: false, value: { procedure: JSON.parse(call.arguments).procedure },
    } }] }
  }
  apply(ctx)
  const service = calls.provided.find(([name]) => name === 'dshForge')[1]
  assert.ok(service.reaEngine.providers.describe().some((provider) => provider.id === 'rea-workbench'))
  assert.equal(typeof service.reaAuthorizer, 'function', 'built-in read-only authorizer must be installed')
  const tool = calls.registered.find((item) => item.name === 'forge_rea')
  const matrix = await tool.execute({ action: 'capabilities' }, { agent })
  const entry = matrix.capabilities.find((item) => item.id === 'function-analysis')
  assert.ok(entry.providers.includes('rea-workbench'))
  assert.equal(entry.available, true, JSON.stringify(entry))
  assert.equal(entry.provider_health[0].available, true)
  const result = await tool.execute({
    action: 'analyze', capability: 'function-analysis', input: { procedure: 'main' },
  }, { agent })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.source, 'provider')
  assert.equal(result.providerId, 'rea-workbench')
  assert.deepEqual(result.result, { procedure: 'main' })
  assert.equal(dispatched.length, 1)
  assert.equal(dispatched[0].name, 'mcp__rea__analyze_function')

  const denied = await tool.execute({
    action: 'analyze', capability: 'function-analysis', input: { tool: 'set_comment', text: 'x' },
  }, { agent })
  assert.equal(denied.ok, false)
  assert.equal(denied.error_code, 'REA_AUTHORIZATION_REQUIRED')
})
