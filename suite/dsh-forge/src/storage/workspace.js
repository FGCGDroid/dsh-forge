import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { checkFileTarget, DirectoryBoundary } from '../security/directory-boundary.js'

export const PROJECT_DIRS = Object.freeze([
  'original', 'capture', 'evidence', 'analysis', 'specifications', 'build',
  'checks', 'checkpoints', 'agents', 'reports',
])

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function projectDirectoryName(projectId) {
  if (typeof projectId !== 'string' || !projectId.trim()) throw new Error('projectId is required')
  const id = projectId.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || id === '.' || id === '..') {
    throw new Error('Invalid projectId for workspace directory')
  }
  return id
}

function pathParts(path) {
  if (typeof path !== 'string' || !path.trim() || /[:\u0000]/.test(path) || isAbsolute(path)) throw new Error('Invalid workspace path')
  const parts = path.split(/[\\/]/)
  if (parts.some(part => !part || part === '.' || part === '..')) throw new Error('Invalid workspace path')
  return parts
}

/** Mediated project files. Directory identities are pinned after initialization. */
export class ProjectWorkspace {
  #base = null
  #boundary = null
  #options

  constructor(baseDir, projectId, { requireAnchored = false } = {}) {
    if (typeof baseDir !== 'string' || !baseDir.trim()) throw new Error('baseDir is required')
    this.baseDir = resolve(baseDir)
    this.projectId = projectId
    this.name = projectDirectoryName(projectId)
    this.root = resolve(this.baseDir, 'projects', this.name)
    this.#options = { requireAnchored }
  }

  async #attach(create = false) {
    if (this.#boundary) await this.#boundary.verify()
    if (!this.#base) {
      if (create) await mkdir(this.baseDir, { recursive: true })
      this.#base = await DirectoryBoundary.pin(this.baseDir, this.#options)
    }
    await this.#base.withDirectory(['projects', this.name], { create }, async () => {})
    if (!this.#boundary) this.#boundary = await DirectoryBoundary.pin(this.root, this.#options)
    await this.#boundary.verify()
  }

  async #access(parts, create, action) {
    if (!this.#boundary) await this.#attach(create)
    return this.#base.withDirectory(['projects', this.name], {}, async (_root, verifyBase) => {
      return this.#boundary.withDirectory(parts, { create }, async (path, verify) => {
        const check = async () => { await verifyBase(); await verify() }
        await check()
        return action(path, check)
      })
    })
  }

  async initialize(metadata = {}) {
    await this.#attach(true)
    for (const dir of PROJECT_DIRS) await this.#access([dir], true, async () => {})
    let exists = true
    await this.#access([], false, async path => {
      try { await checkFileTarget(join(path, 'project.json')) }
      catch (error) { if (error.code !== 'ENOENT') throw error; exists = false }
    })
    if (!exists) {
      const record = { schema_version: '1.0', id: this.projectId, ...metadata }
      await this.writeFile('project.json', JSON.stringify(record, null, 2) + '\n', { allowMetadata: true })
    }
    return this
  }

  /** Returns a checked path for inspection. Use readFile/writeFile for mediated I/O. */
  async resolvePath(relativePath, { createParents = false } = {}) {
    const parts = pathParts(relativePath)
    await this.#access(parts.slice(0, -1), createParents, async path => {
      await checkFileTarget(join(path, parts.at(-1)), { allowMissing: createParents })
    })
    return join(this.root, ...parts)
  }

  async writeFile(relativePath, content, options = {}) {
    if (options.lease !== undefined && (typeof options.lease?.publishFile !== 'function' || options.lease.key !== this.projectId)) {
      throw new Error('A fenced workspace lease is required')
    }
    const parts = pathParts(relativePath)
    if (parts[0].toLowerCase() === 'original') throw new Error('original/ is read-only')
    if (parts.length === 1 && parts[0].toLowerCase() === 'project.json' && options.allowMetadata !== true) {
      throw new Error('project.json can only be written by initialize()')
    }
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8')
    const hash = sha256(bytes)
    await this.#access(parts.slice(0, -1), true, async (path, check) => {
      const target = join(path, parts.at(-1))
      await checkFileTarget(target, { allowMissing: true })
      const temporary = target + '.' + randomUUID() + '.tmp'
      let handle
      try {
        handle = await open(temporary, 'wx+')
        await handle.writeFile(bytes)
        await handle.sync()
        const observed = Buffer.alloc(bytes.length)
        let offset = 0
        while (offset < observed.length) {
          const { bytesRead } = await handle.read(observed, offset, observed.length - offset, offset)
          if (!bytesRead) break
          offset += bytesRead
        }
        if (offset !== bytes.length || sha256(observed) !== hash) throw new Error('Workspace write verification failed')
        await handle.close()
        handle = null
        await check()
        if (options.lease) options.lease.publishFile(temporary, target)
        else await rename(temporary, target)
      } catch (error) {
        await handle?.close().catch(() => {})
        await unlink(temporary).catch(() => {})
        throw error
      }
    })
    return { path: relativePath, hash, size: bytes.length }
  }

  async readFile(relativePath) {
    const parts = pathParts(relativePath)
    return this.#access(parts.slice(0, -1), false, async (path, check) => {
      const target = join(path, parts.at(-1))
      await checkFileTarget(target)
      const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try {
        const content = await handle.readFile()
        await check()
        return { path: relativePath, hash: sha256(content), content }
      } finally { await handle.close() }
    })
  }

  async verifyFile(path, expectedHash) { return (await this.readFile(path)).hash === expectedHash }

  async listFiles(area) {
    if (!PROJECT_DIRS.includes(area)) throw new Error('Unknown workspace area')
    const files = []
    const walk = async parts => {
      const entries = await this.#access(parts, false, path => readdir(path, { withFileTypes: true }))
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        if (entry.isDirectory()) await walk([...parts, entry.name])
        else if (entry.isFile()) files.push([...parts, entry.name].join('/'))
      }
    }
    await walk([area])
    return files.sort()
  }
}

export default ProjectWorkspace
