import test from 'node:test'
import assert from 'node:assert/strict'
import { ForgeStore } from '../../src/core/durable-store.js'
import { EvidenceLedger } from '../../src/evidence/ledger.js'
import { canonicalEvidence } from '../../src/evidence/model.js'

const record = (project, id, extra = {}) => ({
  schema_version: '1.0', project_id: project, id, status: 'OBSERVED', claim: `Claim ${id}`,
  source: { product: 'test' }, timestamp: '2026-12-31T00:00:00.000Z', limitations: ['fixture only'],
  raw_reference: 'capture', ...extra,
})

test('canonicalEvidence 输出统一字段并保守处理未知值', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('model')
    const hash = store.putArtifact(project, JSON.stringify({ seen: true }))
    const ledger = new EvidenceLedger(store)
    ledger.append(project, record(project, 'ev-a', {
      evidence_type: 'source-file', confidence: 0.75, run_id: 'run-1',
      related_task_ids: ['t-1'], content_hash: 'a'.repeat(64),
    }), { visibility: 'public-observation', artifactHash: hash })

    const canonical = ledger.canonical(project, 'ev-a')
    assert.equal(canonical.evidence_id, 'ev-a')
    assert.equal(canonical.project_id, project)
    assert.equal(canonical.source_type, 'test')
    assert.equal(canonical.source_artifact_id, hash)
    assert.equal(canonical.source_hash, 'a'.repeat(64))
    assert.equal(canonical.evidence_type, 'source-file')
    assert.equal(canonical.claim_type, null, '缺失 claim_type 不得编造')
    assert.equal(canonical.confidence, 0.75)
    assert.equal(canonical.created_at, '2026-12-31T00:00:00.000Z')
    assert.equal(canonical.agent_run_id, 'run-1')
    assert.deepEqual(canonical.relationships, [])
    assert.equal(canonical.verified, false)
    assert.equal(canonical.visibility, 'public-observation')
    assert.equal(canonical.revision, 1)

    const missing = canonicalEvidence({
      evidence: {
        id: 'ev-min', project_id: project, status: 'UNKNOWN', claim: 'unknown',
        source: { product: 'test' }, timestamp: '2026-12-31T00:00:00.000Z', limitations: [],
        missing: 'more evidence',
      },
    })
    assert.equal(missing.confidence, null)
    assert.equal(missing.claim_type, null)
    assert.equal(missing.agent_run_id, null)
    assert.equal(missing.source_hash, null)
    assert.equal(missing.verified, false)

    const list = ledger.listCanonical(project, { visibility: 'public-observation' })
    assert.equal(list.length, 1)
    assert.equal(list[0].evidence_id, 'ev-a')
  } finally { store.close() }
})

test('canonicalEvidence verified 只来自独立确认，推断与拒绝不会被算作已验证', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('model-verify')
    const hash = store.putArtifact(project, 'source')
    const ledger = new EvidenceLedger(store)
    ledger.append(project, record(project, 'claim'), { visibility: 'public-observation', artifactHash: hash })
    ledger.append(project, record(project, 'support', { source: { product: 'independent' } }),
      { visibility: 'public-observation', artifactHash: hash })
    assert.equal(ledger.canonical(project, 'claim').verified, false)
    ledger.verify(project, 'claim', 'support', 'independent', 'confirmed')
    const verified = ledger.canonical(project, 'claim')
    assert.equal(verified.verified, true)
    assert.equal(verified.trust_level, 'validated')

    ledger.append(project, record(project, 'guess', {
      status: 'INFERRED', inference_basis: 'guess', alternatives: ['other'], verification: ['test'],
      raw_reference: undefined,
    }), { visibility: 'internal-analysis', artifactHash: hash })
    assert.equal(ledger.canonical(project, 'guess').verified, false)
  } finally { store.close() }
})

test('retrieve 按精确、标签、全文、关系图、可选向量分层并明确降级', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('retrieval')
    const hash = store.putArtifact(project, 'source')
    const ledger = new EvidenceLedger(store)
    ledger.append(project, record(project, 'ev-exact', {
      location: { path: 'src/a.js' }, scope: ['auth', 'entry'], claim: 'Alpha unique claim',
    }), { visibility: 'public-observation', artifactHash: hash })
    ledger.append(project, record(project, 'ev-derived', {
      status: 'DERIVED', related_evidence: ['ev-exact'], derivation: 'deterministic rule',
    }), { visibility: 'derived', artifactHash: hash })
    ledger.append(project, record(project, 'ev-vector'), { visibility: 'public-observation', artifactHash: hash })

    const byPath = await ledger.retrieve(project, 'src/a.js')
    assert.deepEqual(byPath.stages.exact.ids, ['ev-exact'])
    assert.ok(byPath.stages.graph.ids.includes('ev-derived'), '关系图应通过 related_evidence 找到派生证据')
    assert.equal(byPath.items[0].evidence.id, 'ev-exact')

    const byTag = await ledger.retrieve(project, 'auth', { includeGraph: false })
    assert.ok(byTag.stages.tags.ids.includes('ev-exact'))

    const byText = await ledger.retrieve(project, 'Alpha unique', { includeGraph: false })
    assert.ok(byText.stages.fulltext.ids.includes('ev-exact'))

    const noVector = await ledger.retrieve(project, 'Alpha unique')
    assert.equal(noVector.stages.vector.available, false)
    assert.match(noVector.stages.vector.reason, /not configured/)

    const withVector = await ledger.retrieve(project, 'semantic query', {
      includeGraph: false,
      vectorProvider: { async search() { return ['ev-vector'] } },
    })
    assert.equal(withVector.stages.vector.available, true)
    assert.deepEqual(withVector.stages.vector.ids, ['ev-vector'])
    assert.equal(withVector.items[0].evidence.id, 'ev-vector')

    const brokenVector = await ledger.retrieve(project, 'semantic query', {
      vectorProvider: { async search() { throw new Error('embedding service down') } },
    })
    assert.equal(brokenVector.stages.vector.available, true)
    assert.match(brokenVector.stages.vector.error, /embedding service down/)
  } finally { store.close() }
})
