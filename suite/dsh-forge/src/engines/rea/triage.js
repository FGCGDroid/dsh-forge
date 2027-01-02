import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import { inspectStructure } from './structure.js'

const MAX_SCAN = 16 * 1024 * 1024
const MAX_DIRECTORY = 8 * 1024 * 1024
const MAX_ENTRIES = 10000

async function readAt(file, offset, length) {
  const buffer = Buffer.alloc(length)
  let read = 0
  while (read < length) {
    const result = await file.read(buffer, read, length - read, offset + read)
    if (!result.bytesRead) break
    read += result.bytesRead
  }
  return buffer.subarray(0, read)
}

function identify(head, extension) {
  if (head.length >= 4 && head.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) {
    return { format: 'ELF', bits: head[4] === 1 ? 32 : head[4] === 2 ? 64 : null }
  }
  if (head.length >= 2 && head.toString('ascii', 0, 2) === 'MZ') return { format: 'MZ', bits: null }
  if (head.length >= 4 && head.toString('ascii', 0, 4) === 'dex\n') return { format: 'DEX', bits: null }
  if (head.length >= 4 && head.readUInt32BE(0) === 0x504b0304) {
    return { format: ({ '.apk': 'APK/ZIP', '.ipa': 'IPA/ZIP', '.jar': 'JAR/ZIP' })[extension] ?? 'ZIP', bits: null }
  }
  if (head.length >= 4 && [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca].includes(head.readUInt32BE(0))) {
    return { format: 'Mach-O or universal', bits: null }
  }
  return { format: 'unknown', bits: null }
}

async function zipDirectory(file, size) {
  const tail = await readAt(file, Math.max(0, size - 65557), Math.min(size, 65557))
  let end = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { end = i; break }
  }
  if (end < 0) return { entries: [], complete: false, reason: 'ZIP end record not found' }
  const count = tail.readUInt16LE(end + 10), length = tail.readUInt32LE(end + 12), offset = tail.readUInt32LE(end + 16)
  if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) || count === 65535 ||
      length > MAX_DIRECTORY || offset + length > size || count > MAX_ENTRIES) {
    return { entries: [], complete: false, reason: 'Multi-disk, ZIP64 or directory limit' }
  }
  const data = await readAt(file, offset, length), entries = []
  let pos = 0
  while (entries.length < count && pos + 46 <= data.length && data.readUInt32LE(pos) === 0x02014b50) {
    const nameLength = data.readUInt16LE(pos + 28), extra = data.readUInt16LE(pos + 30), comment = data.readUInt16LE(pos + 32)
    if (pos + 46 + nameLength + extra + comment > data.length) break
    entries.push({ name: data.toString('utf8', pos + 46, pos + 46 + nameLength), size: data.readUInt32LE(pos + 24) })
    pos += 46 + nameLength + extra + comment
  }
  return { entries, complete: entries.length === count, ...(entries.length !== count ? { reason: 'Truncated directory' } : {}) }
}

/** Read-only triage of an explicitly supplied local file. No extraction or execution. */
export async function triageFile(path) {
  const file = await open(path, 'r')
  try {
    const before = await file.stat()
    if (!before.isFile()) throw new Error('Expected a regular file')
    const head = await readAt(file, 0, Math.min(before.size, 4096))
    const identity = identify(head, extname(path).toLowerCase())
    const digest = createHash('sha256'), chunk = Buffer.alloc(1024 * 1024)
    let offset = 0
    while (offset < before.size) {
      const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, before.size - offset), offset)
      if (!bytesRead) throw new Error('File changed during analysis')
      digest.update(chunk.subarray(0, bytesRead)); offset += bytesRead
    }
    const scan = await readAt(file, 0, Math.min(before.size, MAX_SCAN))
    const strings = []
    let start = -1, truncated = false
    for (let i = 0; i <= scan.length; i++) {
      const printable = i < scan.length && scan[i] >= 32 && scan[i] <= 126
      if (printable && start < 0) start = i
      if (!printable && start >= 0) {
        if (i - start >= 4) {
          if (strings.length >= 2000) { truncated = true; break }
          strings.push({ offset: start, value: scan.toString('ascii', start, Math.min(i, start + 512)) })
        }
        start = -1
      }
    }
    const archive = ['ZIP', 'APK/ZIP', 'IPA/ZIP', 'JAR/ZIP'].includes(identity.format) ? await zipDirectory(file, before.size) : null
    const structure = await inspectStructure(file, before.size)
    const after = await file.stat()
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error('File changed during analysis')
    return { ...identity, size: before.size, sha256: digest.digest('hex'), strings, archive, structure,
      coverage: { scannedBytes: scan.length, stringLimit: 2000, stringsTruncated: truncated || scan.length < before.size },
      limitations: ['ASCII strings only', 'No decompilation or runtime observation', 'Archive entries are listed without extraction'] }
  } finally { await file.close() }
}

export function compareTriage(before, after) {
  const left = new Set(before.strings.map(s => s.value)), right = new Set(after.strings.map(s => s.value))
  const compareNames = (a, b) => {
    const left = new Set(a.map(item => item.name).filter(Boolean)), right = new Set(b.map(item => item.name).filter(Boolean))
    return { added: [...right].filter(n => !left.has(n)), removed: [...left].filter(n => !right.has(n)) }
  }
  const items = (structure, key) => structure?.slices
    ? structure.slices.flatMap(slice => slice?.[key] ?? [])
    : structure?.[key] ?? []
  return { identicalHash: before.sha256 === after.sha256, added: [...right].filter(s => !left.has(s)),
    removed: [...left].filter(s => !right.has(s)),
    sections: compareNames(items(before.structure, 'sections'), items(after.structure, 'sections')),
    symbols: compareNames(items(before.structure, 'symbols'), items(after.structure, 'symbols')),
    complete: !before.coverage.stringsTruncated && !after.coverage.stringsTruncated &&
      (before.structure?.complete ?? true) && (after.structure?.complete ?? true) }
}
