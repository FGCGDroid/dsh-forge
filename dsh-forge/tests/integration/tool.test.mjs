/**
 * 工具层冒烟测试：把 `forge` 的每个 action 真跑一遍。
 *
 * 目的不是覆盖算法（各模块已有单测），而是确认**入口定义**没写错：
 * 动作分派、参数名、返回结构。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { SCHEMA_VERSION } from '../../src/core/schema.js'
import { grantApproval } from '../../src/security/policy.js'
import { TOOL_NAME, describe, toolDefinition } from '../../index.js'

const tool = () => toolDefinition({ getProducts: () => ({}) })

test('工具定义形状与名称', () => {
  const definition = tool()
  assert.equal(definition.name, TOOL_NAME)
  assert.equal(definition.parameters.type, 'object')
  assert.deepEqual(definition.parameters.required, ['action'])
  assert.equal(typeof definition.execute, 'function')
  assert.equal(typeof definition.output.render, 'function')
})

test('action=schema 返回全部枚举', async () => {
  const result = await tool().execute({ action: 'schema' })
  assert.equal(result.ok, true)
  assert.equal(result.schema_version, SCHEMA_VERSION)
  assert.equal(result.evidence_statuses.length, 4)
  assert.equal(result.task_statuses.length, 15)
  assert.deepEqual(result.formats, ['json', 'markdown'])
})

test('action=evidence 校验证据', async () => {
  const good = await tool().execute({
    action: 'evidence',
    input: {
      schema_version: SCHEMA_VERSION, id: 'ev-1', source: { product: 'rea' },
      claim: 'x', status: 'OBSERVED', timestamp: '2026-12-10T00:00:00Z',
      location: { path: 'a' }, limitations: [],
    },
  })
  assert.equal(good.ok, true, JSON.stringify(good.errors))

  const bad = await tool().execute({ action: 'evidence', input: { schema_version: SCHEMA_VERSION, id: 'ev-2', status: 'OBSERVED' } })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.length > 0)
})

test('action=task：创建、迁移、终态', async () => {
  const definition = tool()

  const created = await definition.execute({ action: 'task', taskId: 'T1' })
  assert.equal(created.ok, true)
  assert.equal(created.status, 'CREATED')

  const toReady = await definition.execute({ action: 'task', taskId: 'T1', to: 'VALIDATING' })
  assert.equal(toReady.ok, true, JSON.stringify(toReady))

  const illegal = await definition.execute({ action: 'task', taskId: 'T1', to: 'SUCCEEDED' })
  assert.equal(illegal.ok, false)
  assert.match(illegal.error, /非法迁移/)

  const missingRun = await definition.execute({ action: 'task', taskId: 'T1', to: 'RUNNING' })
  assert.equal(missingRun.ok, false, 'RUNNING 必须给 runId')
})

test('action=policy：模型面拒绝签发审批，宿主签发的审批仍可校验', async () => {
  const definition = tool()

  const denied = await definition.execute({ action: 'policy', input: { action: 'shell.exec' } })
  assert.equal(denied.decision, 'DENY')

  const granted = await definition.execute({ action: 'policy', input: { kind: 'grant', action: 'project.init', scope: 'p1' } })
  assert.equal(granted.ok, false)
  assert.equal(granted.error_code, 'POLICY_HOST_ONLY')
  assert.equal(granted.approval, undefined, '模型面不得拿到审批令牌')
  const hostApproval = grantApproval({ action: 'project.init', scope: 'p1' })
  assert.equal(hostApproval.ok, true)

  const verified = await definition.execute({
    action: 'policy',
    input: { kind: 'verify', action: 'project.init', scope: 'p1', approval: hostApproval.approval, now: Date.now() },
  })
  assert.equal(verified.ok, true)

  const changed = await definition.execute({
    action: 'policy',
    input: { kind: 'verify', action: 'project.init', scope: 'p2', approval: hostApproval.approval, now: Date.now() },
  })
  assert.equal(changed.ok, false)
  assert.equal(changed.reason_code, 'APPROVAL_PARAMS_CHANGED')
})

test('action=adapter：登记、推进、列表', async () => {
  const definition = tool()
  const manifest = {
    id: 'jadx', name: 'JADX', version: '1.5.0', capabilities: ['READ'],
    permissions: ['READ'], inputs: {}, outputs: {}, timeouts: { execute_ms: 1000 },
    license: 'Apache-2.0', source: 'https://github.com/skylot/jadx',
  }

  const registered = await definition.execute({ action: 'adapter', input: { kind: 'register', manifest } })
  assert.equal(registered.ok, true, JSON.stringify(registered.errors))

  const advanced = await definition.execute({ action: 'adapter', input: { kind: 'advance', id: 'jadx', phase: 'initialize' } })
  assert.equal(advanced.ok, true)

  const listed = await definition.execute({ action: 'adapter', input: { kind: 'list' } })
  assert.equal(listed.registered.length, 1)
  assert.ok(listed.planned.length >= 5)
})

test('action=report：构建并渲染，失效引用被发现', async () => {
  const definition = tool()
  const input = {
    schema_version: SCHEMA_VERSION,
    subject: { name: 'n', path: 'p' }, hash: 'a'.repeat(64), tool_versions: [], analyzed_at: 'x',
    scope: { included: [], excluded: [] }, rules: [],
    findings: [{ title: 'f', severity: 'high', status: 'OBSERVED', evidence_ids: ['ev-1', 'ev-404'] }],
    evidence: [{ schema_version: SCHEMA_VERSION, id: 'ev-1', source: { product: 'rea' }, claim: 'c', status: 'OBSERVED', timestamp: 'x', location: { path: 'p' }, limitations: [] }],
    remediation: [], unanalyzed: [], false_positives: [],
  }

  const result = await definition.execute({ action: 'report', input, format: 'markdown' })
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.deepEqual(result.evidence_check.dangling, ['ev-404'])
  assert.match(result.rendered, /不提供缺乏依据的总分/)
})

test('action=products：两个产品不可用时如实报告', async () => {
  const result = await tool().execute({ action: 'products' })
  assert.equal(result.ok, true)
  assert.equal(result.products['dsh-rea-workbench'], false)
  assert.match(result.note, /GitHub/)
})

test('未知 action 被拒', async () => {
  const result = await tool().execute({ action: 'nope' })
  assert.equal(result.ok, false)
  assert.match(result.error, /未知 action/)
})

test('describe() 如实声明边界', () => {
  const info = describe()
  assert.equal(info.preset, 'forge')
  assert.match(info.note, /DSH 原生子智能体/)
  assert.match(info.note, /不内置或自动启动外部应用/)
  assert.match(info.note, /不是沙箱/)
  assert.deepEqual(info.optional_products, ['dsh-rea-workbench', 'dsh-craft-anything-mode'])
})
