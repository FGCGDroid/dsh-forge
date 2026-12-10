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

import { PRESET_ID, TOOL_NAME, apply, describe } from '../../index.js'

/** 最小 ctx 桩：记录 provide / tools.register / effect / logger 调用 */
function fakeCtx() {
  const calls = { provided: [], registered: [], effects: 0, logs: [] }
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
        return typeof dispose === 'function' ? dispose : () => {}
      },
      get(key) { calls.logs.push(['get', key]); return undefined },
      logger: { info: (...args) => calls.logs.push(args) },
    },
  }
}

test('apply() 注册了 forge 工具（不是只 provide 服务）', () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)

  assert.equal(calls.registered.length, 1, '必须注册且只注册一个工具')
  const tool = calls.registered[0]
  assert.equal(tool.name, TOOL_NAME)
  assert.equal(tool.parameters.required[0], 'action')
  assert.equal(typeof tool.execute, 'function')
})

test('apply() 提供了 dshForge 服务且声明预设 id', () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)

  assert.equal(calls.provided.length, 1)
  const [serviceName, value] = calls.provided[0]
  assert.equal(serviceName, 'dshForge')
  assert.equal(value.preset, PRESET_ID)
  assert.deepEqual(value.optional_products, ['dsh-rea-workbench', 'dsh-craft-anything-mode'])
})

test('apply() 用 effect 包裹注册（可被宿主回收）', () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)
  assert.equal(calls.effects, 1, '注册必须放在 ctx.effect 里，否则卸载后工具残留')
})

test('注册的工具真的能执行（省得注册了个空壳）', async () => {
  const { ctx, calls } = fakeCtx()
  apply(ctx)

  const result = await calls.registered[0].execute({ action: 'schema' })
  assert.equal(result.ok, true)
  assert.equal(result.schema_version, '1.0')
  assert.equal(result.evidence_statuses.length, 4)
})

test('describe() 与实际注册的能力一致', () => {
  const info = describe()
  assert.equal(info.name, 'dsh-forge')
  assert.equal(info.preset, PRESET_ID)
  assert.match(info.note, /不执行外部适配器/)
})
