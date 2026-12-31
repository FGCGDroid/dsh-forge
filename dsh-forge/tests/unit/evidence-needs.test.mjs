import test from 'node:test'
import assert from 'node:assert/strict'

import { ForgeStore } from '../../src/core/durable-store.js'
import { EvidenceLedger } from '../../src/evidence/ledger.js'
import { assessDrift, assessNeeds, createEvidenceBinding, normalizeNeeds } from '../../src/evidence/needs.js'

const evidence = (project, id, extra = {}) => ({
  schema_version: '1.0', project_id: project, id, status: 'OBSERVED', claim: `Claim ${id}`,
  source: { product: 'producer' }, timestamp: new Date().toISOString(), limitations: [],
  raw_reference: 'capture', evidence_type: 'license-declaration', ...extra,
})

test('evidence needs require declared kind, scope and trust level', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('needs')
    const artifact = store.putArtifact(project, 'raw evidence')
    const ledger = new EvidenceLedger(store)
    ledger.append(project, evidence(project, 'ev-1', { scope: ['repo'] }),
      { visibility: 'internal-analysis', artifactHash: artifact })
    assert.equal(assessNeeds({ ledger, project, needs: [{ kind: 'license-declaration', scope: ['repo'] }] }).ok, true)
    const wrongScope = assessNeeds({ ledger, project, needs: [{ kind: 'license-declaration', scope: ['deployed'] }] })
    assert.equal(wrongScope.ok, false)
    const validated = assessNeeds({ ledger, project, needs: [{ kind: 'license-declaration', minTrust: 'validated' }] })
    assert.equal(validated.ok, false)
    ledger.append(project, evidence(project, 'ev-2'), { visibility: 'public-observation', artifactHash: artifact })
    ledger.verify(project, 'ev-1', 'ev-2', 'independent-reviewer', 'confirmed')
    assert.equal(assessNeeds({ ledger, project, needs: [{ kind: 'license-declaration', minTrust: 'validated' }] }).ok, true)
    assert.throws(() => normalizeNeeds([{ kind: '' }]), /kind/)
    assert.throws(() => normalizeNeeds([{ kind: 'x', minTrust: 'guess' }]), /minTrust/)
  } finally {
    store.close()
  }
})

test('evidence revisions follow supersedes chains and drift is conservative', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('revisions')
    const artifact = store.putArtifact(project, 'raw')
    const ledger = new EvidenceLedger(store)
    ledger.append(project, evidence(project, 'ev-1'), { visibility: 'internal-analysis', artifactHash: artifact })
    const binding = createEvidenceBinding({ project, planId: 'plan-1', ledger })
    ledger.append(project, evidence(project, 'ev-2', { supersedes: 'ev-1' }),
      { visibility: 'internal-analysis', artifactHash: artifact })
    ledger.append(project, evidence(project, 'ev-other', { evidence_type: 'other' }),
      { visibility: 'internal-analysis', artifactHash: artifact })
    const revisions = ledger.revisions(project, 'ev-2')
    assert.deepEqual(revisions.map((entry) => entry.evidence.id), ['ev-1', 'ev-2'])
    assert.equal(revisions[1].evidence.revision, 2)
    assert.equal(ledger.latest(project, 'ev-1').evidence.id, 'ev-2')
    assert.throws(() => ledger.verify(project, 'ev-1', 'ev-2', 'producer', 'confirmed'), /independent/)

    const related = ledger.latest(project, 'ev-1')
    assert.equal(related.evidence.id, 'ev-2')
    const firstDrift = assessDrift({ binding, ledger, project })
    assert.equal(firstDrift.stale, true)
    assert.ok(firstDrift.unrelatedNew.includes('ev-other'))

    const fresh = createEvidenceBinding({ project, planId: 'plan-1', ledger })
    assert.equal(assessDrift({ binding: fresh, ledger, project }).stale, false)
  } finally {
    store.close()
  }
})

test('expired or inferred evidence does not satisfy observed requirements', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('trust')
    const artifact = store.putArtifact(project, 'raw')
    const ledger = new EvidenceLedger(store)
    ledger.append(project, evidence(project, 'expired', { expires_at: '2000-01-01T00:00:00Z' }),
      { visibility: 'internal-analysis', artifactHash: artifact })
    ledger.append(project, evidence(project, 'guess', {
      status: 'INFERRED', inference_basis: 'guess', alternatives: ['other'], verification: ['test'],
    }), { visibility: 'public-observation', artifactHash: artifact })
    const needs = [{ kind: 'license-declaration' }]
    const assessment = assessNeeds({ ledger, project, needs })
    assert.equal(assessment.ok, false)
    assert.equal(assessment.missing.length, 1)
    assert.equal(ledger.get(project, 'guess').trustLevel, 'untrusted')
  } finally {
    store.close()
  }
})
