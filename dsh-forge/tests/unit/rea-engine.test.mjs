import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { triageFile, compareTriage, AnalysisProviders, recordTriage, inspectLicenses, inspectHar } from '../../src/engines/rea/index.js'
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

test('bounded ELF and PE metadata is read without executing files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-structure-'))
  try {
    const elf = Buffer.alloc(512)
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(elf)
    elf.writeUInt16LE(62, 18); elf.writeBigUInt64LE(64n, 40)
    elf.writeUInt16LE(64, 58); elf.writeUInt16LE(4, 60); elf.writeUInt16LE(1, 62)
    const names = Buffer.from('\0.shstrtab\0.symtab\0.strtab\0')
    names.copy(elf, 320)
    function section(index, name, type, offset, size, link = 0, entrySize = 0) {
      const p = 64 + index * 64
      elf.writeUInt32LE(name, p); elf.writeUInt32LE(type, p + 4)
      elf.writeBigUInt64LE(BigInt(offset), p + 24); elf.writeBigUInt64LE(BigInt(size), p + 32)
      elf.writeUInt32LE(link, p + 40); elf.writeBigUInt64LE(BigInt(entrySize), p + 56)
    }
    section(1, 1, 3, 320, names.length)
    section(2, 11, 2, 384, 48, 3, 24)
    section(3, 19, 3, 448, 7)
    elf.writeUInt32LE(1, 408); elf[412] = 2; elf.writeUInt16LE(1, 414)
    Buffer.from('\0alpha\0').copy(elf, 448)
    const elfPath = join(dir, 'sample.elf')
    await writeFile(elfPath, elf)
    const result = await triageFile(elfPath)
    assert.equal(result.structure.architecture, 'x86_64')
    assert.equal(result.structure.sections[2].name, '.symtab')
    assert.equal(result.structure.symbols[0].name, 'alpha')
    const pe = Buffer.alloc(512)
    pe.write('MZ'); pe.writeUInt32LE(128, 60); pe.writeUInt32LE(0x4550, 128)
    pe.writeUInt16LE(0x8664, 132); pe.writeUInt16LE(1, 134); pe.writeUInt16LE(112, 148)
    pe.writeUInt16LE(0x20b, 152); pe.write('.text', 264)
    const pePath = join(dir, 'sample.exe')
    await writeFile(pePath, pe)
    const other = await triageFile(pePath)
    assert.equal(other.structure.format, 'PE')
    assert.equal(other.structure.sections[0].name, '.text')
    assert.ok(compareTriage(result, other).symbols.removed.includes('alpha'))
    pe.writeUInt32LE(0xffffffff, 60)
    await writeFile(pePath, pe)
    assert.equal((await triageFile(pePath)).structure.complete, false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('Mach-O load commands and universal slices are inspected with bounds', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-macho-'))
  try {
    const thin = Buffer.alloc(300)
    thin.writeUInt32LE(0xfeedfacf, 0); thin.writeUInt32LE(0x100000c, 4)
    thin.writeUInt32LE(3, 16); thin.writeUInt32LE(216, 20)
    thin.writeUInt32LE(0x19, 32); thin.writeUInt32LE(152, 36); thin.writeUInt32LE(1, 96)
    thin.write('__text', 104); thin.write('__TEXT', 120)
    thin.writeUInt32LE(0xc, 184); thin.writeUInt32LE(40, 188); thin.writeUInt32LE(24, 192)
    thin.write('libtest.dylib\0', 208)
    thin.writeUInt32LE(2, 224); thin.writeUInt32LE(24, 228)
    thin.writeUInt32LE(256, 232); thin.writeUInt32LE(1, 236)
    thin.writeUInt32LE(272, 240); thin.writeUInt32LE(7, 244)
    thin.writeUInt32LE(1, 256); thin[260] = 0x0f; thin.write('\0alpha\0', 272)
    const fat = Buffer.alloc(332)
    fat.writeUInt32BE(0xcafebabe, 0); fat.writeUInt32BE(1, 4)
    fat.writeUInt32BE(0x100000c, 8); fat.writeUInt32BE(32, 16); fat.writeUInt32BE(300, 20)
    thin.copy(fat, 32)
    const path = join(dir, 'sample.bin')
    await writeFile(path, fat)
    const result = await triageFile(path), slice = result.structure.slices[0]
    assert.equal(result.structure.complete, true)
    assert.equal(slice.architecture, 'arm64')
    assert.equal(slice.sections[0].name, '__text')
    assert.equal(slice.imports[0], 'libtest.dylib')
    assert.equal(slice.symbols[0].name, 'alpha')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('offline inventories retain declarations and redact HAR payload data', () => {
  const licenses = inspectLicenses(JSON.stringify({ packages: {
    '': { name: 'root', version: '1', license: 'MIT' },
    'node_modules/example': { version: '2' },
  } }))
  assert.equal(licenses.entries.length, 2)
  assert.equal(licenses.unknownLicenses, 1)
  const result = inspectHar(JSON.stringify({ log: { entries: [{
    request: { method: 'GET', url: 'https://user:secret@example.org/private/token?key=secret', headers: [{ value: 'secret' }] },
    response: { status: 200, content: { mimeType: 'application/json; charset=utf-8', text: 'secret' } },
  }] } }))
  assert.equal(result.groups[0].origin, 'https://example.org')
  assert.equal(result.groups[0].contentType, 'application/json')
  assert.ok(!JSON.stringify(result).includes('secret'))
  assert.ok(!JSON.stringify(result).includes('private'))
  assert.throws(() => inspectHar('{}'), /entries/)
  assert.throws(() => inspectLicenses(' '.repeat(16 * 1024 * 1024 + 1)), /16 MiB/)
})
