import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { triageFile, compareTriage, AnalysisProviders, recordTriage } from '../../src/engines/rea/index.js'
import { ForgeStore } from '../../src/core/durable-store.js'
import { EvidenceLedger } from '../../src/evidence/ledger.js'

test('local triage hashes files and records internal evidence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-rea-'))
  const store = new ForgeStore(':memory:')
  try {
    const path = join(dir, 'sample.bin')
    await writeFile(path, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 0, 0, 0, 65, 66, 67, 68, 0]))
    const first = await triageFile(path)
    assert.equal(first.format, 'ELF')
    assert.equal(first.bits, 64)
    assert.equal(first.sha256.length, 64)
    assert.ok(first.strings.some(s => s.value === 'ABCD'))
    assert.equal(compareTriage(first, first).identicalHash, true)
    const project = store.createProject('p'), ledger = new EvidenceLedger(store)
    const a = await recordTriage({ store, ledger, project, path })
    const b = await recordTriage({ store, ledger, project, path })
    assert.equal(a.record.visibility, 'internal-analysis')
    assert.equal(a.record.evidence.id, b.record.evidence.id)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('external providers require declared capability and explicit authorization', async () => {
  const providers = new AnalysisProviders()
  let calls = 0
  providers.register({ id: 'mock', capabilities: ['static'], analyze: async () => ++calls })
  await assert.rejects(providers.analyze('mock', 'static', {}, () => false), /authorization/)
  await assert.rejects(providers.analyze('mock', 'runtime', {}, () => true), /Unsupported/)
  assert.equal(calls, 0)
  assert.equal(await providers.analyze('mock', 'static', {}, () => true), 1)
})

test('ZIP directory is listed without extracting entries', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-zip-'))
  try {
    const name = Buffer.from('../outside.txt'), central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(name.length, 28); name.copy(central, 46)
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0)
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10)
    end.writeUInt32LE(central.length, 12); end.writeUInt32LE(local.length, 16)
    const path = join(dir, 'sample.apk')
    await writeFile(path, Buffer.concat([local, central, end]))
    const result = await triageFile(path)
    assert.equal(result.format, 'APK/ZIP')
    assert.equal(result.archive.complete, true)
    assert.equal(result.archive.entries[0].name, '../outside.txt')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
