import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ForgeStore } from '../../src/core/durable-store.js'
import { EvidenceLedger } from '../../src/evidence/ledger.js'
import { createBuildContract } from '../../src/evidence/build-contract.js'

const record = (project, id, status = 'OBSERVED', extra = {}) => ({
  schema_version: '1.0', project_id: project, id, status, claim: `Claim ${id}`,
  source: { product: 'test' }, timestamp: new Date().toISOString(), limitations: [],
  ...(status === 'OBSERVED' ? { raw_reference: 'capture' } : {}), ...extra,
})

test('ledger enforces project scope, source registration and append-only IDs', () => {
  const store = new ForgeStore(':memory:')
  try {
    const p = store.createProject('p'), q = store.createProject('q')
    const hash = store.putArtifact(p, 'capture')
    const ledger = new EvidenceLedger(store)
    const options = { visibility: 'public-observation', artifactHash: hash }
    ledger.append(p, record(p, 'a'), options)
    assert.throws(() => ledger.append(p, record(p, 'a'), options), /Duplicate/)
    assert.throws(() => ledger.append(q, record(q, 'b'), options), /Source artifact/)
    assert.throws(() => ledger.append(p, record(q, 'b'), options), /project mismatch/)
    assert.throws(() => ledger.append(p, record(p, 'd', 'DERIVED', {
      related_evidence: ['missing'], derivation: 'rule',
    }), { visibility: 'derived', artifactHash: hash }), /Unknown evidence/)
    assert.equal(store.checkpoint(p).snapshot.evidence.length, 1)
  } finally { store.close() }
})

test('clean-room handoff checks transitive provenance and excludes inference', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('p'), artifactHash = store.putArtifact(project, 'source')
    const ledger = new EvidenceLedger(store)
    ledger.append(project, record(project, 'public'), { visibility: 'public-observation', artifactHash })
    ledger.append(project, record(project, 'internal'), { visibility: 'internal-analysis', artifactHash })
    ledger.append(project, record(project, 'derived', 'DERIVED', {
      related_evidence: ['internal'], derivation: 'rule',
    }), { visibility: 'derived', artifactHash })
    ledger.append(project, record(project, 'guess', 'INFERRED', {
      inference_basis: 'guess', alternatives: ['other'], verification: ['test'],
    }), { visibility: 'public-observation', artifactHash })
    const options = { ledger, project, mode: 'clean-room' }
    const rules = id => [{ text: 'Implement behavior', evidenceIds: [id] }]
    assert.equal(createBuildContract({ ...options, rules: rules('public') }).evidence.length, 1)
    assert.throws(() => createBuildContract({ ...options, rules: rules('derived') }), /boundary/)
    assert.throws(() => createBuildContract({ ...options, rules: rules('guess') }), /Unverified/)
    assert.throws(() => createBuildContract({ ...options, mode: 'deep', rules: rules('derived') }), /authorization/)
    assert.equal(createBuildContract({ ...options, mode: 'deep', rules: rules('derived'),
      authorization: { project, allowInternalAnalysis: true } }).evidence.length, 2)
  } finally { store.close() }
})

test('verification requires distinct supporting evidence', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('p'), artifactHash = store.putArtifact(project, 'source')
    const ledger = new EvidenceLedger(store)
    for (const id of ['a', 'b']) ledger.append(project, record(project, id), { visibility: 'public-observation', artifactHash })
    assert.throws(() => ledger.verify(project, 'a', 'a', 'reviewer', 'confirmed'), /distinct/)
    ledger.append(project, record(project, 'derived', 'DERIVED', {
      related_evidence: ['a'], derivation: 'rule',
    }), { visibility: 'derived', artifactHash })
    assert.throws(() => ledger.verify(project, 'a', 'derived', 'reviewer', 'confirmed'), /depends/)
    assert.ok(ledger.verify(project, 'a', 'b', 'reviewer', 'confirmed'))
    assert.equal(store.checkpoint(project).snapshot.verifications.length, 1)
  } finally { store.close() }
})

test('version 1 database migrates without losing existing tasks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-migrate-')), path = join(dir, 'forge.db')
  let store = new ForgeStore(path)
  try {
    const project = store.createProject('p')
    store.addTasks(project, [{ id: 'a', title: 'a' }])
    store.db.exec('DROP TRIGGER evidence_search_insert; DROP TABLE evidence_search; DROP TABLE evidence_verifications; DROP TABLE evidence; ALTER TABLE tasks DROP COLUMN task_state; PRAGMA user_version=1;')
    store.close(); store = null
    store = new ForgeStore(path)
    assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, 5)
    assert.equal(store.claim(project).id, 'a')
    assert.deepEqual(store.checkpoint(project).snapshot.evidence, [])
  } finally { store?.close(); rmSync(dir, { recursive: true, force: true }) }
})

test('search and relationship traversal respect project and visibility boundaries', () => {
  const store = new ForgeStore(':memory:')
  try {
    const p = store.createProject('p'), q = store.createProject('q')
    const ledger = new EvidenceLedger(store), hash = store.putArtifact(p, 'source'), other = store.putArtifact(q, 'other')
    ledger.append(p, record(p, 'public', 'OBSERVED', { claim: 'Navigation menu' }), { visibility: 'public-observation', artifactHash: hash })
    ledger.append(p, record(p, 'internal', 'OBSERVED', { claim: 'Navigation internals', related_evidence: ['public'] }),
      { visibility: 'internal-analysis', artifactHash: hash })
    ledger.append(q, record(q, 'other', 'OBSERVED', { claim: 'Navigation elsewhere' }), { visibility: 'public-observation', artifactHash: other })
    assert.equal(ledger.search(p, 'Navigation').length, 2)
    assert.equal(ledger.search(p, hash).length, 2)
    assert.equal(ledger.search(p, 'public')[0].evidence.id, 'public')
    assert.deepEqual(ledger.related(p, 'public').map(e => e.evidence.id).sort(), ['internal', 'public'])
    assert.deepEqual(ledger.related(p, 'public', { visibility: ['public-observation'] }).map(e => e.evidence.id), ['public'])
    assert.equal(ledger.search(p, '" OR *').length, 0)
  } finally { store.close() }
})

test('version 3 migration indexes existing evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-search-')), path = join(dir, 'forge.db')
  let store = new ForgeStore(path)
  try {
    const p = store.createProject('p'), hash = store.putArtifact(p, 'source')
    new EvidenceLedger(store).append(p, record(p, 'existing'), { visibility: 'public-observation', artifactHash: hash })
    store.db.exec('DROP TRIGGER evidence_search_insert; DROP TABLE evidence_search; PRAGMA user_version=3;')
    store.close(); store = new ForgeStore(path)
    assert.equal(new EvidenceLedger(store).search(p, 'Claim').length, 1)
  } finally { store.close(); rmSync(dir, { recursive: true, force: true }) }
})
