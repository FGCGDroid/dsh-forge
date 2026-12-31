/**
 * 策略与审批测试（规格 §6.3 / §6.4）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { CAPABILITIES, DECISIONS, REGISTRY, RISK_LEVELS, approvalDigest, decide, grantApproval, verifyApproval } from '../../src/security/policy.js'

test('§6.3 判定值与能力枚举固定', () => {
  assert.deepEqual([...DECISIONS], ['ALLOW', 'DENY', 'REQUIRE_APPROVAL'])
  assert.deepEqual([...CAPABILITIES], ['READ', 'WRITE', 'EXECUTE', 'NETWORK', 'SYSTEM'])
})

test('未登记动作默认拒绝', () => {
  assert.equal(decide({ action: 'shell.exec' }).decision, 'DENY')
  assert.equal(decide({ action: 'shell.exec' }).reason_code, 'ACTION_NOT_REGISTERED')
  assert.equal(decide({}).decision, 'DENY')
})

test('能力越界与未声明网络/写入被拒', () => {
  assert.equal(decide({ action: 'project.read', capability: 'NETWORK' }).reason_code, 'CAPABILITY_NOT_DECLARED')
  assert.equal(decide({ action: 'project.read', capability: 'FLY' }).reason_code, 'CAPABILITY_UNKNOWN')
  assert.equal(decide({ action: 'project.read', network: true }).reason_code, 'NETWORK_NOT_DECLARED')
  assert.equal(decide({ action: 'project.read', write: true }).reason_code, 'WRITE_NOT_DECLARED')
})

test('只读动作直接允许', () => {
  const verdict = decide({ action: 'evidence.read', capability: 'READ' })
  assert.equal(verdict.decision, 'ALLOW')
  assert.equal(verdict.reason_code, 'REGISTERED')
})

test('需要审批的动作：没有审批 → REQUIRE_APPROVAL，不是允许', () => {
  const pending = decide({ action: 'project.init', scope: 'p1' })
  assert.equal(pending.decision, 'REQUIRE_APPROVAL')
  assert.equal(pending.reason_code, 'APPROVAL_MISSING')
})

test('审批绑定动作与参数：参数一变即失效', () => {
  const granted = grantApproval({ action: 'project.init', scope: 'p1', actor: 'me', now: 1000 })
  assert.equal(granted.ok, true)

  assert.equal(decide({ action: 'project.init', scope: 'p1', approval: granted.approval, now: 2000 }).decision, 'ALLOW')

  const changed = decide({ action: 'project.init', scope: 'p2', approval: granted.approval, now: 2000 })
  assert.equal(changed.decision, 'REQUIRE_APPROVAL')
  assert.equal(changed.reason_code, 'APPROVAL_PARAMS_CHANGED', '关键参数变化必须重新审批')

  const otherAction = decide({ action: 'adapter.execute', scope: 'p1', approval: granted.approval, now: 2000 })
  assert.equal(otherAction.reason_code, 'APPROVAL_ACTION_MISMATCH')
})

test('审批过期失效', () => {
  const granted = grantApproval({ action: 'project.init', scope: 'p1', ttlMs: 100, now: 0 })
  assert.equal(decide({ action: 'project.init', scope: 'p1', approval: granted.approval, now: 50 }).decision, 'ALLOW')
  const expired = decide({ action: 'project.init', scope: 'p1', approval: granted.approval, now: 500 })
  assert.equal(expired.decision, 'REQUIRE_APPROVAL')
  assert.equal(expired.reason_code, 'APPROVAL_EXPIRED')
})

test('审批缺少过期时间 → 拒绝（不能变成永久授权）', () => {
  const { action, scope } = { action: 'project.init', scope: 'p1' }
  const bad = { action, scope, digest: approvalDigest(action, scope), expires_at: null }
  assert.equal(verifyApproval(bad, { action, scope }, 0).reason_code, 'APPROVAL_NO_EXPIRY')
})

test('grantApproval 拒绝空动作', () => {
  assert.equal(grantApproval({ action: '' }).ok, false)
})

test('注册表覆盖工具声明的全部动作（防止漏登记被默认拒绝）', () => {
  for (const action of ['project.init', 'project.read', 'task.transition', 'task.read', 'evidence.record', 'evidence.read', 'knowledge.record', 'knowledge.read', 'rea.capabilities', 'rea.analyze', 'rea.provider.analyze', 'adapter.list', 'adapter.execute', 'report.build', 'workflow.plan', 'workflow.read', 'workflow.run', 'workflow.cancel', 'workflow.approve']) {
    assert.ok(REGISTRY[action] !== undefined, `${action} 未登记`)
  }
})

test('继承自 Object.prototype 的名称不能作为登记动作', () => {
  for (const action of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    const result = decide({ action })
    assert.equal(result.decision, 'DENY')
    assert.equal(result.reason_code, 'ACTION_NOT_REGISTERED')
  }
})

test('一次性 nonce：执行路径消费后重放必须拒绝', () => {
  const granted = grantApproval({ action: 'project.init', scope: 'p1', actor: 'me', now: 1000 })
  assert.equal(granted.ok, true)
  const first = decide({
    action: 'project.init', capability: 'WRITE', scope: 'p1', approval: granted.approval,
    now: 2000, consumeApproval: true,
  })
  assert.equal(first.decision, 'ALLOW')
  const replay = decide({
    action: 'project.init', capability: 'WRITE', scope: 'p1', approval: granted.approval,
    now: 2000, consumeApproval: true,
  })
  assert.equal(replay.decision, 'REQUIRE_APPROVAL')
  assert.equal(replay.reason_code, 'APPROVAL_REPLAYED')
})

test('L0–L5 显式风险映射：每个登记动作有等级，判定结果带 risk_level，可设置上限', () => {
  assert.deepEqual(Object.keys(RISK_LEVELS), ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'])
  for (const [level, entry] of Object.entries(RISK_LEVELS)) {
    assert.equal(entry.rank, Number(level.slice(1)))
    assert.ok(entry.name && entry.description)
  }
  for (const [action, entry] of Object.entries(REGISTRY)) {
    assert.ok(Object.hasOwn(RISK_LEVELS, entry.riskLevel), `${action} 缺少有效 riskLevel`)
    const allowed = decide({ action: 'report.build', maxRiskLevel: 'L0' })
    assert.equal(allowed.risk_level, 'L0')
    assert.equal(allowed.risk_name, '只读观测')
  }
  assert.equal(decide({ action: 'evidence.read' }).risk_level, 'L0')
  assert.equal(decide({ action: 'evidence.record' }).risk_level, 'L1')
  assert.equal(decide({ action: 'workflow.plan' }).risk_level, 'L2')
  assert.equal(decide({ action: 'workflow.run' }).risk_level, 'L3')
  assert.equal(decide({ action: 'workflow.approve' }).risk_level, 'L4')
  const granted = grantApproval({ action: 'adapter.execute', scope: { task: 1 }, now: 1000 })
  assert.equal(decide({
    action: 'adapter.execute', scope: { task: 1 }, approval: granted.approval, now: 2000,
  }).risk_level, 'L4')

  const ceiling = decide({ action: 'evidence.record', maxRiskLevel: 'L0' })
  assert.equal(ceiling.decision, 'DENY')
  assert.equal(ceiling.reason_code, 'RISK_EXCEEDS_CEILING')
  assert.equal(ceiling.risk_level, 'L1')
  assert.equal(decide({ action: 'evidence.read', maxRiskLevel: 'L9' }).reason_code, 'RISK_LEVEL_UNKNOWN')
})
