/**
 * Adapter 清单与生命周期测试（规格 §7.1 / §7.2）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { ADAPTER_LIFECYCLE, PLANNED_ADAPTERS, createRegistry, validateManifest } from '../../src/adapters/registry.js'

const manifest = (over = {}) => ({
  id: 'jadx',
  name: 'JADX',
  version: '1.5.0',
  capabilities: ['READ', 'EXECUTE'],
  permissions: ['READ'],
  inputs: { type: 'object' },
  outputs: { type: 'object' },
  timeouts: { execute_ms: 60000 },
  license: 'Apache-2.0',
  source: 'https://github.com/skylot/jadx',
  ...over,
})

test('§7.2 合格清单通过并补生命周期', () => {
  const verdict = validateManifest(manifest())
  assert.equal(verdict.ok, true, JSON.stringify(verdict.errors))
  assert.deepEqual(verdict.value.lifecycle, [...ADAPTER_LIFECYCLE])
})

test('§7.2 缺字段被点名', () => {
  for (const field of ['id', 'name', 'version', 'capabilities', 'inputs', 'outputs', 'timeouts', 'license', 'source']) {
    const broken = manifest()
    delete broken[field]
    assert.equal(validateManifest(broken).ok, false, `缺 ${field} 应失败`)
  }
})

test('§7.2 未知能力与超能力权限被拒', () => {
  assert.equal(validateManifest(manifest({ capabilities: ['READ', 'FLY'] })).ok, false)
  const overPerm = validateManifest(manifest({ capabilities: ['READ'], permissions: ['WRITE'] }))
  assert.equal(overPerm.ok, false)
  assert.ok(overPerm.errors.some((e) => e.includes('未在 capabilities')))
})

test('§7.2 timeouts.execute_ms 必须正整数', () => {
  assert.equal(validateManifest(manifest({ timeouts: {} })).ok, false)
  assert.equal(validateManifest(manifest({ timeouts: { execute_ms: 0 } })).ok, false)
})

test('§7.1 生命周期只能按序推进', () => {
  const registry = createRegistry()
  assert.equal(registry.register(manifest()).ok, true)

  assert.equal(registry.advance('jadx', 'initialize').ok, true)
  assert.equal(registry.advance('jadx', 'execute').ok, false, '不能跳步')
  assert.equal(registry.advance('jadx', 'healthCheck').ok, true)
  assert.equal(registry.advance('jadx', 'describeCapabilities').ok, true)

  const step = registry.advance('jadx', 'validateInput')
  assert.equal(step.ok, true)
  assert.equal(registry.get('jadx').phase, 'validateInput')
})

test('未登记的 adapter 不能推进或取消', () => {
  const registry = createRegistry()
  assert.equal(registry.advance('nope', 'initialize').ok, false)
  assert.equal(registry.cancel('nope').ok, false)
})

test('重复注册被拒', () => {
  const registry = createRegistry()
  assert.equal(registry.register(manifest()).ok, true)
  const again = registry.register(manifest())
  assert.equal(again.ok, false)
  assert.match(again.errors[0], /重复/)
})

test('cancel 只登记，不执行任何外部动作', () => {
  const registry = createRegistry()
  registry.register(manifest())
  const result = registry.cancel('jadx', '用户取消')
  assert.equal(result.ok, true)
  assert.equal(result.cancelled, true)
  assert.match(result.note, /不执行|不终止/)
})

test('§7.3 计划中的适配器全部标为未实现（不得宣称可用）', () => {
  assert.ok(PLANNED_ADAPTERS.length >= 5)
  for (const adapter of PLANNED_ADAPTERS) {
    assert.equal(adapter.status, 'not-implemented', `${adapter.id} 不得标成已实现`)
  }
})
