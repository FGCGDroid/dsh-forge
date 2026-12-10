/**
 * Shared Core 契约测试（对应 V2.0 规格 §5.1 / §5.2 / §5.3 / §5.4）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import {
  SCHEMA_VERSION,
  EVIDENCE_STATUSES,
  TASK_STATUSES,
  ADAPTER_CAPABILITIES,
  ADAPTER_LIFECYCLE,
  REPORT_SECTIONS,
  compatibleVersion,
  project,
  task,
  run,
  evidence,
  artifact,
  report,
} from '../../src/core/schema.js'

const ev = (over = {}) => ({
  schema_version: SCHEMA_VERSION,
  id: 'ev-000001',
  source: { product: 'rea', adapter: 'jadx', tool_version: '1.4.0' },
  claim: 'MainActivity 导出了 intent-filter',
  status: 'OBSERVED',
  timestamp: '2026-12-10T00:00:00Z',
  location: { path: 'AndroidManifest.xml' },
  limitations: [],
  ...over,
})

test('§5.4 版本兼容：主版本必须一致', () => {
  assert.equal(compatibleVersion('1.0').ok, true)
  assert.equal(compatibleVersion('1.7').ok, true, '次版本向后兼容')
  assert.equal(compatibleVersion('2.0').ok, false, '主版本不同必须拒绝')
  assert.equal(compatibleVersion(1).ok, false)
})

test('枚举与规格一致', () => {
  assert.deepEqual([...EVIDENCE_STATUSES], ['OBSERVED', 'DERIVED', 'INFERRED', 'UNKNOWN'])
  assert.equal(TASK_STATUSES.length, 10)
  assert.deepEqual([...ADAPTER_CAPABILITIES], ['READ', 'WRITE', 'EXECUTE', 'NETWORK', 'SYSTEM'])
  assert.deepEqual([...ADAPTER_LIFECYCLE], [
    'initialize', 'healthCheck', 'describeCapabilities', 'validateInput',
    'execute', 'cancel', 'collectArtifacts', 'shutdown',
  ])
  assert.equal(REPORT_SECTIONS.length, 11)
})

test('Project：缺字段点名，合格补 schema_version', () => {
  const ok = project({
    schema_version: SCHEMA_VERSION, id: 'p1', name: '样例', mode: 'clean-room',
    scope: { target: 'x' }, created_at: '2026-12-10T00:00:00Z', config_version: '1',
  })
  assert.equal(ok.ok, true, JSON.stringify(ok.errors))
  assert.equal(ok.value.schema_version, SCHEMA_VERSION)

  const bad = project({ schema_version: SCHEMA_VERSION, id: 'p1' })
  assert.equal(bad.ok, false)
  assert.ok(bad.errors.length > 3)
  assert.equal(project({ schema_version: '2.0', id: 'p', name: 'n', mode: 'deep', scope: {}, created_at: 'x', config_version: '1' }).ok, false)
})

test('Task / Run：状态与 attempt 受约束', () => {
  assert.equal(task({ schema_version: SCHEMA_VERSION, id: 't', project_id: 'p', type: 'study', status: 'READY' }).ok, true)
  assert.equal(task({ schema_version: SCHEMA_VERSION, id: 't', project_id: 'p', type: 'study', status: 'DONE' }).ok, false)

  assert.equal(run({ schema_version: SCHEMA_VERSION, id: 'r', task_id: 't', attempt: 1, environment: {}, tool_versions: {} }).ok, true)
  assert.equal(run({ schema_version: SCHEMA_VERSION, id: 'r', task_id: 't', attempt: 0, environment: {}, tool_versions: {} }).ok, false, 'attempt 从 1 开始')
})

test('§5.3 Evidence：四种状态各有硬约束', () => {
  assert.equal(evidence(ev()).ok, true)

  const observedNoRecord = evidence(ev({ location: undefined }))
  assert.equal(observedNoRecord.ok, false)
  assert.ok(observedNoRecord.errors.some((e) => e.includes('OBSERVED')))

  const derived = evidence(ev({ status: 'DERIVED' }))
  assert.equal(derived.ok, false)
  assert.ok(derived.errors.some((e) => e.includes('related_evidence')))
  assert.ok(derived.errors.some((e) => e.includes('derivation')))

  const inferred = evidence(ev({ status: 'INFERRED' }))
  assert.equal(inferred.ok, false)
  assert.ok(inferred.errors.some((e) => e.includes('inference_basis')))
  assert.ok(inferred.errors.some((e) => e.includes('alternatives')))
  assert.ok(inferred.errors.some((e) => e.includes('verification')))

  const unknown = evidence(ev({ status: 'UNKNOWN' }))
  assert.equal(unknown.ok, false)
  assert.ok(unknown.errors.some((e) => e.includes('missing')))

  assert.equal(evidence(ev({ status: 'UNKNOWN', missing: '没有抓包' })).ok, true)
})

test('Artifact：sha256 必须 64 位小写十六进制', () => {
  const base = { schema_version: SCHEMA_VERSION, id: 'a1', project_id: 'p1', kind: 'screenshot', size: 10, created_at: '2026-12-10T00:00:00Z' }
  assert.equal(artifact({ ...base, sha256: 'a'.repeat(64) }).ok, true)
  assert.equal(artifact({ ...base, sha256: 'A'.repeat(64) }).ok, false, '大写不接受')
  assert.equal(artifact({ ...base, sha256: 'abc' }).ok, false)
})

test('Report：缺小节与无证据的 finding 都被拒', () => {
  const finding = { title: 'x', severity: 'high', status: 'OBSERVED', evidence_ids: ['ev-000001'] }
  const good = {
    schema_version: SCHEMA_VERSION,
    subject: { name: 'n', path: 'p' }, hash: 'a'.repeat(64), tool_versions: [], analyzed_at: 'x',
    scope: { included: [], excluded: [] }, rules: [], findings: [finding], evidence: [ev()],
    remediation: [], unanalyzed: [], false_positives: [],
  }
  assert.equal(report(good).ok, true, JSON.stringify(report(good).errors))

  const missingSection = { ...good }
  delete missingSection.false_positives
  assert.equal(report(missingSection).ok, false)

  const noEvidence = { ...good, findings: [{ ...finding, evidence_ids: [] }] }
  assert.equal(report(noEvidence).ok, false)
  assert.ok(report(noEvidence).errors.some((e) => e.includes('证据')))

  const badStatus = { ...good, findings: [{ ...finding, status: 'CONFIRMED' }] }
  assert.equal(report(badStatus).ok, false)
})
