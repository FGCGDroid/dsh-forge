import { constants } from 'node:fs'
import { access, lstat, mkdir, open, realpath } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

const same = (a, b) => a.dev === b.dev && a.ino === b.ino
const directory = info => info.isDirectory() && !info.isSymbolicLink()
const rejected = () => Object.assign(new Error('Links or changed workspace directories are forbidden'), { code: 'WORKSPACE_DIRECTORY_CHANGED' })
const validPart = part => typeof part === 'string' && part !== '' && part !== '.' && part !== '..' && !/[\\/\u0000:]/.test(part)

/** Pins a directory identity. Linux additionally anchors traversal to open directory descriptors. */
export class DirectoryBoundary {
  #identity
  #canonical
  #anchored

  static async pin(path, { requireAnchored = false } = {}) {
    const boundary = new DirectoryBoundary()
    boundary.path = resolve(path)
    const info = await lstat(boundary.path)
    if (!directory(info)) throw rejected()
    boundary.#identity = info
    boundary.#canonical = await realpath(boundary.path)
    if (relative(boundary.path, boundary.#canonical) !== '') throw rejected()
    boundary.#anchored = false
    if (process.platform === 'linux' && constants.O_DIRECTORY && constants.O_NOFOLLOW) {
      try { await access('/proc/self/fd'); boundary.#anchored = true } catch { /* portable checks below */ }
    }
    if (requireAnchored && !boundary.#anchored) throw new Error('Anchored workspace access is unavailable')
    await boundary.verify()
    return boundary
  }

  get canonical() { return this.#canonical }
  get anchored() { return this.#anchored }

  async verify() {
    const info = await lstat(this.path)
    if (!directory(info) || !same(info, this.#identity) || await realpath(this.path) !== this.#canonical) throw rejected()
  }

  /** The callback must complete all I/O before returning and must not retain the path. */
  async withDirectory(parts, { create = false } = {}, action) {
    if (!Array.isArray(parts) || parts.some(part => !validPart(part))) throw new Error('Invalid directory path')
    await this.verify()
    const handles = []
    const chain = []
    let logical = this.path
    let current = this.path
    const flags = constants.O_RDONLY | (constants.O_DIRECTORY ?? 0) | (constants.O_NOFOLLOW ?? 0)
    try {
      if (this.#anchored) {
        const root = await open(current, flags)
        handles.push(root)
        if (!same(await root.stat(), this.#identity)) throw rejected()
        current = `/proc/self/fd/${root.fd}`
      }
      for (const part of parts) {
        const next = join(current, part)
        logical = join(logical, part)
        if (create) {
          try { await mkdir(next) } catch (error) { if (error.code !== 'EEXIST') throw error }
        }
        let info
        if (this.#anchored) {
          let handle
          try { handle = await open(next, flags) }
          catch (error) {
            if (['ELOOP', 'ENOTDIR'].includes(error.code)) throw rejected()
            throw error
          }
          handles.push(handle)
          info = await handle.stat()
          current = `/proc/self/fd/${handle.fd}`
        } else {
          info = await lstat(next)
          current = next
        }
        if (!directory(info)) throw rejected()
        chain.push({ path: logical, info })
      }
      const verify = async () => {
        await this.verify()
        for (const entry of chain) {
          const info = await lstat(entry.path)
          if (!directory(info) || !same(info, entry.info)) throw rejected()
        }
      }
      await verify()
      const result = await action(current, verify)
      await verify()
      return result
    } finally {
      for (const handle of handles.reverse()) await handle.close().catch(() => {})
    }
  }
}

export async function checkFileTarget(path, { allowMissing = false } = {}) {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink() || !info.isFile()) throw new Error('Links and non-regular targets are forbidden')
  } catch (error) {
    if (allowMissing && error.code === 'ENOENT') return
    throw error
  }
}
