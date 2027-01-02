import { lstat, mkdir, realpath, readFile, open, rename, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, resolve, isAbsolute, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'

const contains = (root, target) => {
  const rel = relative(root, target)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}

/** Mediated file access for trusted build workers. OS isolation is still required for processes. */
export class BuildWorkspace {
  constructor(buildRoot, studyRoot, lease = null) {
    this.buildRoot = resolve(buildRoot)
    this.studyRoot = resolve(studyRoot)
    if (lease !== null && typeof lease?.publishFile !== 'function') throw new Error('A fenced workspace lease is required')
    this.lease = lease
  }
  withLease(lease) {
    if (typeof lease?.publishFile !== 'function') throw new Error('A fenced workspace lease is required')
    const workspace = new BuildWorkspace(this.buildRoot, this.studyRoot, lease)
    workspace.root = this.root
    return workspace
  }
  async initialize() {
    const build = await realpath(this.buildRoot), study = await realpath(this.studyRoot)
    if (contains(build, study) || contains(study, build)) throw new Error('Study and build roots must be separate')
    this.root = build
    return this
  }
  async target(path, createParents = false) {
    if (!this.root) throw new Error('Workspace not initialized')
    if (typeof path !== 'string' || !path || /[:\u0000]/.test(path) || isAbsolute(path)) throw new Error('Invalid build path')
    const parts = path.split(/[\\/]/)
    if (parts[0] !== 'app' || parts.length < 2 || parts.some(p => !p || p === '.' || p === '..')) {
      throw new Error('Only app paths are permitted')
    }
    let current = this.root
    for (const [index, part] of parts.entries()) {
      current = join(current, part)
      const last = index === parts.length - 1
      let info
      try { info = await lstat(current) }
      catch (error) {
        if (error.code !== 'ENOENT') throw error
        if (!last && createParents) {
          await mkdir(current)
          info = await lstat(current)
        } else if (!last) throw error
      }
      if (info?.isSymbolicLink() || (!last && info && !info.isDirectory()) || (last && info && !info.isFile())) {
        throw new Error('Links and non-regular targets are forbidden')
      }
    }
    return current
  }
  async read(path) {
    const target = await this.target(path)
    const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try { return await handle.readFile('utf8') } finally { await handle.close() }
  }
  async write(path, content) {
    if (typeof content !== 'string') throw new Error('Text content required')
    const target = await this.target(path, true)
    const temporary = target + '.' + randomUUID() + '.tmp'
    const handle = await open(temporary, 'wx')
    try {
      await handle.writeFile(content, 'utf8')
      await handle.close()
      if (this.lease) this.lease.publishFile(temporary, target)
      else await rename(temporary, target)
    } catch (error) {
      await handle.close().catch(() => {})
      await unlink(temporary).catch(() => {})
      throw error
    }
  }
}
