/**
 * Project workspace layout (FORGE 2.0 §10).
 *
 * SQLite holds structured state; larger project material lives in a bounded
 * workspace directory. This module creates the directory layout and mediates
 * project-file writes: path traversal and symlink escapes are rejected, the
 * original sample directory is never writable, and files are written via a
 * temporary sibling, fsync and content-hash verification before rename.
 */

import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises'
import { constants } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

export const PROJECT_DIRS = Object.freeze([
  'original', 'capture', 'evidence', 'analysis', 'specifications', 'build',
  'checks', 'checkpoints', 'agents', 'reports',
])

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const isInside = (parent, child) => {
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep) && !rel.startsWith('..' + '/'))
}

/** Normalize a project id to a single safe directory name. */
export function projectDirectoryName(projectId) {
  if (typeof projectId !== 'string' || projectId.trim() === '') throw new Error('projectId is required')
  const id = projectId.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id) || id === '.' || id === '..') {
    throw new Error('Invalid projectId for workspace directory')
  }
  return id
}

export class ProjectWorkspace {
  constructor(baseDir, projectId) {
    if (typeof baseDir !== 'string' || baseDir.trim() === '') throw new Error('baseDir is required')
    this.baseDir = resolve(baseDir)
    this.projectId = projectId
    this.name = projectDirectoryName(projectId)
    this.root = resolve(this.baseDir, 'projects', this.name)
  }

  /** Create the layout and (if absent) project.json. Idempotent. */
  async initialize(metadata = {}) {
    await mkdir(this.baseDir, { recursive: true })
    await mkdir(this.root, { recursive: true })
    for (const dir of PROJECT_DIRS) await mkdir(join(this.root, dir), { recursive: true })
    const metadataPath = join(this.root, 'project.json')
    try {
      await lstat(metadataPath)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      const record = {
        schema_version: '1.0',
        id: this.projectId,
        ...metadata,
      }
      await this.writeFile('project.json', JSON.stringify(record, null, 2) + '\n', { allowMetadata: true })
    }
    return this
  }

  /**
   * Resolve a project-relative path inside the workspace, rejecting absolute
   * paths, traversal, links and non-regular targets.
   */
  async resolvePath(relativePath, { createParents = false } = {}) {
    if (typeof relativePath !== 'string' || relativePath.trim() === '' ||
        relativePath.includes('\u0000') || relativePath.includes(':') || isAbsolute(relativePath)) {
      throw new Error('Invalid workspace path')
    }
    const parts = relativePath.split(/[\\/]/)
    if (parts.some((part) => part === '' || part === '.' || part === '..')) {
      throw new Error('Invalid workspace path')
    }
    await lstat(this.root)
    let current = this.root
    for (const [index, part] of parts.entries()) {
      current = join(current, part)
      const last = index === parts.length - 1
      let info = null
      try { info = await lstat(current) } catch (error) {
        if (error.code !== 'ENOENT') throw error
        if (!last && createParents) {
          await mkdir(current)
          info = await lstat(current)
        } else if (last && !createParents) {
          throw new Error('Workspace path does not exist')
        }
      }
      if (info?.isSymbolicLink() || (!last && info && !info.isDirectory()) || (last && info && !info.isFile())) {
        throw new Error('Links and non-regular workspace targets are forbidden')
      }
    }
    if (!isInside(this.root, current)) throw new Error('Workspace path escapes project root')
    return current
  }

  /**
   * Write one file atomically. original/ is always read-only; project.json can
   * only be written by initialize().
   */
  async writeFile(relativePath, content, options = {}) {
    if (options.lease !== undefined && (typeof options.lease?.publishFile !== 'function' || options.lease.key !== this.projectId)) {
      throw new Error('A fenced workspace lease is required')
    }
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8')
    const parts = String(relativePath).split(/[\\/]/)
    if (parts[0].toLowerCase() === 'original') throw new Error('original/ is read-only')
    if (parts.length === 1 && parts[0] === 'project.json' && options.allowMetadata !== true) {
      throw new Error('project.json can only be written by initialize()')
    }
    const target = await this.resolvePath(relativePath, { createParents: true })
    const temporary = target + '.' + randomUUID() + '.tmp'
    const expected = sha256(bytes)
    let handle
    try {
      handle = await open(temporary, 'wx')
      await handle.writeFile(bytes)
      await handle.sync()
      await handle.close()
      handle = null
      const observed = sha256(await readFile(temporary))
      if (observed !== expected) throw new Error('Workspace write verification failed')
      if (options.lease) options.lease.publishFile(temporary, target)
      else await rename(temporary, target)
    } catch (error) {
      await handle?.close().catch(() => {})
      await unlink(temporary).catch(() => {})
      throw error
    }
    return { path: relativePath, hash: expected, size: bytes.length }
  }

  async readFile(relativePath) {
    const target = await this.resolvePath(relativePath)
    const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const bytes = await handle.readFile()
      return { path: relativePath, hash: sha256(bytes), content: bytes }
    } finally {
      await handle.close()
    }
  }

  /** Verify that a stored file still matches the expected SHA-256. */
  async verifyFile(relativePath, expectedHash) {
    const file = await this.readFile(relativePath)
    return file.hash === expectedHash
  }

  /** List regular files recursively inside one top-level area. */
  async listFiles(area) {
    if (!PROJECT_DIRS.includes(area)) throw new Error('Unknown workspace area')
    const directory = join(this.root, area)
    const info = await lstat(directory)
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Workspace area is not a directory')
    const files = []
    const walk = async (dir, prefix) => {
      const entries = await readdir(dir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name
        if (entry.isDirectory()) await walk(join(dir, entry.name), rel)
        else if (entry.isFile()) files.push(`${area}/${rel}`)
      }
    }
    await walk(directory, '')
    return files.sort()
  }
}

export default ProjectWorkspace
