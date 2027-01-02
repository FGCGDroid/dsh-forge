import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ForgeStore } from '../../src/core/durable-store.js'
import { EvidenceLedger } from '../../src/evidence/ledger.js'
import { prepareCraft } from '../../src/engines/craft/prepare.js'
import { SPEC_SECTIONS } from '../../src/engines/craft/spec.js'
import { BuildWorkspace } from '../../src/engines/craft/workspace.js'
import { recordTriage } from '../../src/engines/rea/index.js'

test('hybrid handoff permits authorized deep analysis and denies clean-room leakage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-hybrid-')), store = new ForgeStore(':memory:')
  try {
    const file = join(dir, 'sample.bin')
    await writeFile(file, 'sample data')
    const project = store.createProject('hybrid'), ledger = new EvidenceLedger(store)
    const { record } = await recordTriage({ store, ledger, project, path: file })
    const id = record.evidence.id
    const options = { ledger, project, rules: [{ text: 'Behavior', evidenceIds: [id] }] }
    assert.throws(() => prepareCraft({ ...options, mode: 'clean-room' }), /boundary/)
    const result = prepareCraft({ ...options, mode: 'deep', authorization: { project, allowInternalAnalysis: true } })
    assert.equal(result.ready, false)
    assert.equal(result.contract.evidence.length, 1)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('craft preparation validates linked specifications', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('craft'), ledger = new EvidenceLedger(store)
    const artifactHash = store.putArtifact(project, 'capture')
    ledger.append(project, { schema_version: '1.0', id: 'ev-1', project_id: project, status: 'OBSERVED',
      claim: 'Visible behavior', source: { product: 'study' }, timestamp: new Date().toISOString(),
      raw_reference: 'sha256:' + artifactHash, limitations: [] }, { visibility: 'public-observation', artifactHash })
    const specText = SPEC_SECTIONS.map(s => '## ' + s.title + '\nBehavior ev-1 [待确认]').join('\n')
    const result = prepareCraft({ ledger, project, mode: 'clean-room',
      rules: [{ text: 'Render behavior', evidenceIds: ['ev-1'] }], specText,
      requirements: { goal: 'Render settings page', scope: { include: ['settings'], exclude: [] },
        inputs: ['capture'], outputs: ['app/index.html'], environment: { runtime: 'node' },
        acceptance: ['renders'], open_questions: [] },
      plan: { steps: [{ id: 'S1', goal: 'Build page', inputs: ['spec.md'], outputs: ['app/index.html'],
        preconditions: [], depends_on: [], risk: 'low', verification: 'renders', token_budget: 1000 }] } })
    assert.equal(result.ready, true, JSON.stringify(result.checks))
  } finally { store.close() }
})

test('build workspace rejects traversal, overlapping roots and linked directories', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-workspace-'))
  try {
    const build = join(dir, 'build'), study = join(dir, 'study')
    await mkdir(build); await mkdir(study)
    await assert.rejects(new BuildWorkspace(build, dir).initialize(), /separate/)
    const workspace = await new BuildWorkspace(build, study).initialize()
    await workspace.write('app/nested/index.html', 'hello')
    assert.equal(await workspace.read('app/nested/index.html'), 'hello')
    await assert.rejects(workspace.read('app/../study/file'), /permitted/)
    await assert.rejects(workspace.write('spec.md', 'no'), /permitted/)
    await symlink(study, join(build, 'app', 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    await assert.rejects(workspace.write('app/linked/file', 'no'), /Links/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
