import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ForgeStore } from '../../src/core/durable-store.js'
import { EvidenceLedger } from '../../src/evidence/ledger.js'
import { assessDrift, assessNeeds, createEvidenceBinding, normalizeNeeds } from '../../src/evidence/needs.js'
import { importCraftEvidence } from '../../src/evidence/craft-bridge.js'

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

test('Craft evidence bridge imports append-only file evidence with parent ordering and idempotency', async () => {
  const root = await mkdtemp(join(tmpdir(), 'forge-craft-evidence-'))
  const store = new ForgeStore(':memory:')
  try {
    await mkdir(join(root, 'investigation'), { recursive: true })
    const base = {
      schema_version: '1.0', source: { product: 'craft-project' },
      timestamp: new Date().toISOString(), environment: { os: 'test', runtime: 'node' },
      limitations: ['fixture only'],
    }
    const observed = {
      ...base, id: 'craft-observed', status: 'OBSERVED', evidence_type: 'source-file',
      claim: 'file read succeeded', location: { path: 'src/a.js' },
    }
    const derived = {
      ...base, id: 'craft-derived', status: 'DERIVED', evidence_type: 'behavior',
      claim: 'function returns one', related_evidence: ['craft-observed'], derivation: 'read source and assertion',
    }
    // Derived appears before its parent: the bridge must defer rather than drop it.
    await writeFile(join(root, 'investigation', 'evidence.jsonl'),
      [derived, observed].map((item) => JSON.stringify(item)).join('\n') + '\n')
    const project = store.createProject('craft-bridge')
    const ledger = new EvidenceLedger(store)
    const first = await importCraftEvidence({ project, root, store, ledger })
    assert.equal(first.ok, true, JSON.stringify(first))
    assert.deepEqual(first.imported, ['craft-observed', 'craft-derived'])
    assert.equal(first.malformed, 0)
    assert.equal(ledger.list(project).length, 2)
    const importedDerived = ledger.get(project, 'craft-derived')
    assert.equal(importedDerived.visibility, 'derived')
    assert.equal(importedDerived.evidence.source.product, 'craft-project')
    assert.equal(importedDerived.evidence.related_evidence[0], 'craft-observed')
    assert.equal(ledger.get(project, 'craft-observed').visibility, 'internal-analysis')
    const second = await importCraftEvidence({ project, root, store, ledger })
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.deepEqual(second.imported, [])
    assert.deepEqual(second.skipped.sort(), ['craft-derived', 'craft-observed'])

    const updated = { ...observed, claim: 'source file was re-read', location: { path: 'src/b.js' } }
    await writeFile(join(root, 'investigation', 'evidence.jsonl'), JSON.stringify(updated) + '\n')
    const third = await importCraftEvidence({ project, root, store, ledger })
    assert.equal(third.ok, true, JSON.stringify(third))
    assert.equal(third.imported.length, 1)
    assert.match(third.imported[0], /^craft-observed#r2-/)
    assert.equal(third.superseded[0].id, 'craft-observed')
    const latest = ledger.latest(project, 'craft-observed')
    assert.equal(latest.evidence.id, third.imported[0])
    const history = ledger.revisions(project, latest.evidence.id)
    assert.equal(history.length, 2)
    assert.equal(history[1].evidence.claim, 'source file was re-read')
    assert.equal(history[1].evidence.supersedes, 'craft-observed')
  } finally {
    store.close()
    await rm(root, { recursive: true, force: true })
  }
})
