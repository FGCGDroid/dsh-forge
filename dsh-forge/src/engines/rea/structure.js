const MAX_SECTIONS = 4096
const MAX_TABLE = 1024 * 1024
const MAX_SYMBOLS = 5000
const architectures = {
  elf: { 3: 'x86', 40: 'arm', 62: 'x86_64', 183: 'arm64', 243: 'riscv' },
  pe: { 0x14c: 'x86', 0x8664: 'x86_64', 0x1c4: 'arm', 0xaa64: 'arm64' },
  macho: { 7: 'x86', 0x1000007: 'x86_64', 12: 'arm', 0x100000c: 'arm64' },
}
const cstring = (buffer, offset) => {
  if (offset < 0 || offset >= buffer.length) return ''
  const slice = buffer.subarray(offset, Math.min(buffer.length, offset + 513)), end = slice.indexOf(0)
  return end < 0 ? '' : slice.toString('utf8', 0, end)
}
const numeric = value => {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Unsafe file offset')
  return n
}

/** Read bounded executable metadata without loading or executing the file. */
export async function inspectStructure(file, size, baseOffset = 0, allowFat = true) {
  async function read(offset, length) {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
        length > MAX_TABLE || offset + length > size) throw new Error('Invalid or oversized table')
    const result = Buffer.alloc(length)
    let pos = 0
    while (pos < length) {
      const { bytesRead } = await file.read(result, pos, length - pos, baseOffset + offset + pos)
      if (!bytesRead) throw new Error('Truncated table')
      pos += bytesRead
    }
    return result
  }
  if (size < 4) return null
  const magic = (await read(0, 4)).readUInt32BE()
  let format
  try {
    if (magic === 0x7f454c46) {
      format = 'ELF'
      const ident = await read(0, 16), bits = ident[4] === 1 ? 32 : ident[4] === 2 ? 64 : 0
      if (!bits || ![1, 2].includes(ident[5])) throw new Error('Invalid ELF identification')
      const le = ident[5] === 1, header = await read(0, bits === 64 ? 64 : 52)
      const u16 = (b, o) => le ? b.readUInt16LE(o) : b.readUInt16BE(o)
      const u32 = (b, o) => le ? b.readUInt32LE(o) : b.readUInt32BE(o)
      const word = (b, o) => bits === 32 ? u32(b, o) : numeric(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o))
      const machine = u16(header, 18), offset = word(header, bits === 64 ? 40 : 32)
      const entrySize = u16(header, bits === 64 ? 58 : 46), count = u16(header, bits === 64 ? 60 : 48)
      const namesIndex = u16(header, bits === 64 ? 62 : 50), minimum = bits === 64 ? 64 : 40
      if (!count) return { format, bits, architecture: architectures.elf[machine] ?? 'unknown', sections: [], symbols: [],
        complete: false, limitations: ['No section table or extended section numbering'] }
      if (count > MAX_SECTIONS || entrySize < minimum || namesIndex >= count) throw new Error('Invalid section table')
      const table = await read(offset, entrySize * count), sections = []
      for (let i = 0; i < count; i++) {
        const b = table.subarray(i * entrySize, (i + 1) * entrySize)
        sections.push({ nameOffset: u32(b, 0), type: u32(b, 4), offset: word(b, bits === 64 ? 24 : 16),
          size: word(b, bits === 64 ? 32 : 20), link: u32(b, bits === 64 ? 40 : 24),
          entrySize: word(b, bits === 64 ? 56 : 36) })
      }
      const names = sections[namesIndex], strings = names.size ? await read(names.offset, names.size) : Buffer.alloc(0)
      const symbols = [], limitations = []
      const symbolTables = sections.filter(s => s.type === 2 || s.type === 11)
      if (symbolTables.length > 8) limitations.push('Symbol table count limited')
      for (const section of symbolTables.slice(0, 8)) {
        const linked = sections[section.link], minimumSymbol = bits === 64 ? 24 : 16
        if (!linked || section.entrySize < minimumSymbol || section.size > MAX_TABLE || linked.size > MAX_TABLE) {
          limitations.push('Symbol table omitted'); continue
        }
        const entries = await read(section.offset, section.size), names = await read(linked.offset, linked.size)
        for (let p = 0; p + minimumSymbol <= entries.length; p += section.entrySize) {
          if (symbols.length >= MAX_SYMBOLS) { limitations.push('Symbol limit reached'); break }
          const name = cstring(names, u32(entries, p)), info = entries[p + (bits === 64 ? 4 : 12)]
          const index = u16(entries, p + (bits === 64 ? 6 : 14))
          if (name) symbols.push({ name, kind: info & 15, undefined: index === 0 })
        }
      }
      return { format, bits, architecture: architectures.elf[machine] ?? 'unknown',
        sections: sections.map(s => ({ name: cstring(strings, s.nameOffset), type: s.type, offset: s.offset, size: s.size })),
        symbols, complete: limitations.length === 0, limitations }
    }
    if ((magic >>> 16) === 0x4d5a) {
      format = 'PE'
      const dos = await read(0, 64), peOffset = dos.readUInt32LE(60), header = await read(peOffset, 24)
      if (header.readUInt32LE(0) !== 0x4550) throw new Error('Invalid PE signature')
      const machine = header.readUInt16LE(4), count = header.readUInt16LE(6), optionalSize = header.readUInt16LE(20)
      if (count > MAX_SECTIONS || optionalSize < 2) throw new Error('Invalid PE section count')
      const optional = await read(peOffset + 24, optionalSize), type = optional.readUInt16LE(0)
      if (![0x10b, 0x20b].includes(type)) throw new Error('Invalid PE optional header')
      const table = await read(peOffset + 24 + optionalSize, count * 40), sections = []
      for (let i = 0; i < count; i++) {
        const p = i * 40
        sections.push({ name: cstring(Buffer.concat([table.subarray(p, p + 8), Buffer.from([0])]), 0),
          rva: table.readUInt32LE(p + 12), size: table.readUInt32LE(p + 16), offset: table.readUInt32LE(p + 20) })
      }
      const imports = [], symbols = [], limitations = [], directory = type === 0x20b ? 112 : 96
      const locate = rva => {
        const section = sections.find(s => rva >= s.rva && rva - s.rva < s.size)
        return section ? { offset: section.offset + rva - section.rva, remaining: section.size - (rva - section.rva) } : null
      }
      if (optional.length >= directory + 8) {
        const rva = optional.readUInt32LE(directory), length = optional.readUInt32LE(directory + 4)
        if (rva && length) {
          const location = locate(rva)
          if (!location || location.remaining < 40) limitations.push('Invalid export directory')
          else {
            const header = await read(location.offset, 40), count = header.readUInt32LE(24)
            const names = locate(header.readUInt32LE(32))
            if (count > MAX_SYMBOLS || (count && (!names || names.remaining < count * 4))) {
              limitations.push('Export names limited or invalid')
            } else if (count) {
              const pointers = await read(names.offset, count * 4)
              for (let i = 0; i < count; i++) {
                const name = locate(pointers.readUInt32LE(i * 4))
                if (!name) { limitations.push('Invalid export name'); continue }
                const value = cstring(await read(name.offset, Math.min(512, name.remaining)), 0)
                if (value) symbols.push({ name: value, kind: 'export' })
              }
            }
          }
        }
      }
      if (optional.length >= directory + 16) {
        const rva = optional.readUInt32LE(directory + 8), size = optional.readUInt32LE(directory + 12)
        if (rva && size) {
          const s = sections.find(s => rva >= s.rva && rva - s.rva < s.size)
          if (!s) limitations.push('Import directory outside sections')
          else {
            const available = Math.min(size, s.size - (rva - s.rva), 20 * 256)
            const data = await read(s.offset + rva - s.rva, available)
            let terminated = false
            for (let p = 0; p + 20 <= data.length; p += 20) {
              const nameRva = data.readUInt32LE(p + 12)
              if (!nameRva) { terminated = true; break }
              const n = sections.find(s => nameRva >= s.rva && nameRva - s.rva < s.size)
              if (!n) { limitations.push('Import name outside sections'); continue }
              const pos = nameRva - n.rva
              imports.push(cstring(await read(n.offset + pos, Math.min(512, n.size - pos)), 0))
            }
            if (!terminated) limitations.push('Import directory truncated or limited')
          }
        }
      }
      return { format, bits: type === 0x20b ? 64 : 32, architecture: architectures.pe[machine] ?? 'unknown',
        sections, imports, symbols, complete: limitations.length === 0, limitations }
    }
    const thin = [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]
    if (thin.includes(magic)) {
      format = 'Mach-O'
      const le = [0xcefaedfe, 0xcffaedfe].includes(magic), bits = [0xfeedfacf, 0xcffaedfe].includes(magic) ? 64 : 32
      const u32 = (b, o) => le ? b.readUInt32LE(o) : b.readUInt32BE(o)
      const header = await read(0, bits === 64 ? 32 : 28), cpu = u32(header, 4)
      const count = u32(header, 16), length = u32(header, 20)
      if (count > MAX_SECTIONS) throw new Error('Invalid Mach-O command count')
      const commands = await read(header.length, length), sections = [], imports = [], symbols = [], limitations = []
      const name = b => cstring(Buffer.concat([b, Buffer.from([0])]), 0)
      let p = 0
      for (let i = 0; i < count; i++) {
        if (p + 8 > commands.length) throw new Error('Truncated Mach-O command')
        const cmd = u32(commands, p) & 0x7fffffff, size = u32(commands, p + 4)
        if (size < 8 || p + size > commands.length) throw new Error('Invalid Mach-O command size')
        const data = commands.subarray(p, p + size)
        if (cmd === 1 || cmd === 0x19) {
          const wide = cmd === 0x19, head = wide ? 72 : 56, stride = wide ? 80 : 68
          if (size < head) throw new Error('Truncated Mach-O segment')
          const n = u32(data, wide ? 64 : 48)
          if (n > MAX_SECTIONS || head + n * stride > size || sections.length + n > MAX_SECTIONS) {
            throw new Error('Invalid Mach-O section count')
          }
          for (let j = 0; j < n; j++) {
            const s = data.subarray(head + j * stride, head + (j + 1) * stride)
            const sectionSize = wide ? numeric(le ? s.readBigUInt64LE(40) : s.readBigUInt64BE(40)) : u32(s, 36)
            sections.push({ name: name(s.subarray(0, 16)), segment: name(s.subarray(16, 32)),
              size: sectionSize, offset: u32(s, wide ? 48 : 40) })
          }
        } else if ([0xc, 0x18, 0x1f, 0x23].includes(cmd)) {
          if (size < 24 || u32(data, 8) < 24) throw new Error('Invalid Mach-O library command')
          const library = cstring(data, u32(data, 8))
          if (library) imports.push(library)
          else limitations.push('Invalid library name')
        } else if (cmd === 2) {
          if (size < 24) throw new Error('Invalid Mach-O symbol command')
          const offset = u32(data, 8), n = u32(data, 12), stringsOffset = u32(data, 16), stringsSize = u32(data, 20)
          const stride = bits === 64 ? 16 : 12
          if (n > MAX_SYMBOLS || stringsSize > MAX_TABLE) { limitations.push('Symbol table limited'); p += size; continue }
          const entries = await read(offset, n * stride), strings = await read(stringsOffset, stringsSize)
          for (let j = 0; j < n; j++) {
            const q = j * stride, symbol = cstring(strings, u32(entries, q))
            if (symbol) symbols.push({ name: symbol, undefined: (entries[q + 4] & 0x0e) === 0 })
          }
        }
        p += size
      }
      return { format, bits, architecture: architectures.macho[cpu] ?? 'unknown', sections, imports, symbols,
        complete: limitations.length === 0, limitations }
    }
    if (allowFat && [0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca].includes(magic)) {
      format = 'Mach-O universal'
      const le = [0xbebafeca, 0xbfbafeca].includes(magic), wide = [0xcafebabf, 0xbfbafeca].includes(magic)
      const u32 = (b, o) => le ? b.readUInt32LE(o) : b.readUInt32BE(o)
      const word = (b, o) => wide ? numeric(le ? b.readBigUInt64LE(o) : b.readBigUInt64BE(o)) : u32(b, o)
      const count = u32(await read(0, 8), 4), stride = wide ? 32 : 20
      if (!count || count > 32) throw new Error('Invalid universal architecture count')
      const table = await read(8, count * stride), slices = []
      for (let i = 0; i < count; i++) {
        const p = i * stride, offset = word(table, p + 8), length = word(table, p + (wide ? 16 : 12))
        if (offset + length > size || length < 4) throw new Error('Invalid universal slice')
        slices.push(await inspectStructure(file, length, baseOffset + offset, false))
      }
      return { format, slices, complete: slices.every(s => s?.format === 'Mach-O' && s.complete === true), limitations: [] }
    }
    return null
  } catch (error) {
    return { format, complete: false, limitations: [String(error.message)] }
  }
}
