import { constants } from 'node:fs'
import { open, rename, unlink } from 'node:fs/promises'
import { join, resolve, isAbsolute, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { checkFileTarget, DirectoryBoundary } from '../../security/directory-boundary.js'

const contains = (root, target) => {
  const rel = relative(root, target)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}

function pathParts(path) {
  if (typeof path !== 'string' || !path || /[:\u0000]/.test(path) || isAbsolute(path)) throw new Error('Invalid build path')
  const parts = path.split(/[\\/]/)
  if (parts[0] !== 'app' || parts.length < 2 || parts.some(part => !part || part === '.' || part === '..')) {
    throw new Error('Only app paths are permitted')
  }
  return parts
}

/** Mediated file access for trusted build workers. OS isolation is required for external processes. */
export class BuildWorkspace {
  #build = null
  #study = null
  #options

  constructor(buildRoot, studyRoot, lease = null, { requireAnchored = false } = {}) {
    this.buildRoot = resolve(buildRoot)
    this.studyRoot = resolve(studyRoot)
    if (lease !== null && typeof lease?.publishFile !== 'function') throw new Error('A fenced workspace lease is required')
    this.lease = lease
    this.#options = { requireAnchored }
  }

  withLease(lease) {
    if (typeof lease?.publishFile !== 'function') throw new Error('A fenced workspace lease is required')
    const workspace = new BuildWorkspace(this.buildRoot, this.studyRoot, lease, this.#options)
    workspace.#build = this.#build
    workspace.#study = this.#study
    workspace.root = this.root
    return workspace
  }

  async initialize() {
    if (this.#build) { await this.#build.verify(); await this.#study.verify(); return this }
    const build = await DirectoryBoundary.pin(this.buildRoot, this.#options)
    const study = await DirectoryBoundary.pin(this.studyRoot, this.#options)
    if (contains(build.canonical, study.canonical) || contains(study.canonical, build.canonical)) {
      throw new Error('Study and build roots must be separate')
    }
    this.#build = build
    this.#study = study
    this.root = build.canonical
    return this
  }

  async #access(parts, create, action) {
    if (!this.#build) throw new Error('Workspace not initialized')
    await this.#study.verify()
    return this.#build.withDirectory(parts.slice(0, -1), { create }, async (path, verify) => {
      const check = async () => { await this.#study.verify(); await verify() }
      return action(join(path, parts.at(-1)), check)
    })
  }

  /** Returns a checked path for inspection. Use read/write for mediated I/O. */
  async target(path, createParents = false) {
    const parts = pathParts(path)
    await this.#access(parts, createParents, target => checkFileTarget(target, { allowMissing: createParents }))
    return join(this.root, ...parts)
  }

  async read(path) {
    return this.#access(pathParts(path), false, async (target, check) => {
      await checkFileTarget(target)
      const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
      try { const result = await handle.readFile('utf8'); await check(); return result }
      finally { await handle.close() }
    })
  }

  async write(path, content) {
    if (typeof content !== 'string') throw new Error('Text content required')
    return this.#access(pathParts(path), true, async (target, check) => {
      await checkFileTarget(target, { allowMissing: true })
      const temporary = target + '.' + randomUUID() + '.tmp'
      const handle = await open(temporary, 'wx')
      try {
        await handle.writeFile(content, 'utf8')
        await handle.sync()
        await handle.close()
        await check()
        if (this.lease) this.lease.publishFile(temporary, target)
        else await rename(temporary, target)
      } catch (error) {
        await handle.close().catch(() => {})
        await unlink(temporary).catch(() => {})
        throw error
      }
    })
  }
}
