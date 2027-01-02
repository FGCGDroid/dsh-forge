import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DirectoryBoundary } from '../../src/security/directory-boundary.js'
import { ProjectWorkspace } from '../../src/storage/workspace.js'
import { BuildWorkspace } from '../../src/engines/craft/workspace.js'

async function linkDirectory(t, target, link) {
  try { await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir'); return true }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('Directory links unavailable'); return false }
    throw error
  }
}

test('project initialization refuses linked roots and intermediate directories', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-boundary-'))
  try {
    const outside = join(dir, 'outside'), base = join(dir, 'base')
    await mkdir(outside)
    await mkdir(join(base, 'projects'), { recursive: true })
    if (!await linkDirectory(t, outside, join(base, 'projects', 'project'))) return
    await assert.rejects(new ProjectWorkspace(base, 'project').initialize())
    await assert.rejects(access(join(outside, 'project.json')))
    const linkedBase = join(dir, 'linked-base')
    if (!await linkDirectory(t, outside, linkedBase)) return
    await assert.rejects(new ProjectWorkspace(linkedBase, 'p').initialize())
    await assert.rejects(access(join(outside, 'projects')))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('pinned project and build roots reject replacement and linked descendants', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-boundary-replace-'))
  try {
    const outside = join(dir, 'outside')
    await mkdir(outside)
    const project = await new ProjectWorkspace(join(dir, 'base'), 'p').initialize()
    const build = await new BuildWorkspace(join(project.root, 'build'), join(project.root, 'capture')).initialize()
    await build.write('app/a.txt', 'original')
    await rename(join(project.root, 'build'), join(project.root, 'old-build'))
    if (!await linkDirectory(t, outside, join(project.root, 'build'))) return
    await assert.rejects(build.write('app/a.txt', 'escape'))
    await assert.rejects(build.read('app/a.txt'))
    await assert.rejects(access(join(outside, 'app')))
    await rename(project.root, project.root + '-old')
    if (!await linkDirectory(t, outside, project.root)) return
    await assert.rejects(project.writeFile('reports/x.txt', 'escape'))
    await assert.rejects(project.initialize())
    await assert.rejects(access(join(outside, 'reports')))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('directory handles stay anchored during a swap on Linux', { skip: process.platform !== 'linux' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-boundary-anchor-'))
  try {
    const root = join(dir, 'root'), outside = join(dir, 'outside')
    await mkdir(join(root, 'child'), { recursive: true })
    await mkdir(outside)
    await writeFile(join(root, 'child', 'value'), 'inside')
    await writeFile(join(outside, 'value'), 'outside')
    const boundary = await DirectoryBoundary.pin(root, { requireAnchored: true })
    await assert.rejects(boundary.withDirectory(['child'], {}, async (path, check) => {
      await rename(join(root, 'child'), join(root, 'old'))
      if (!await linkDirectory(t, outside, join(root, 'child'))) throw new Error('link unavailable')
      assert.equal(await readFile(join(path, 'value'), 'utf8'), 'inside')
      await check()
    }))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('strict anchoring refuses platforms without directory descriptor support', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forge-boundary-strict-'))
  try {
    if (process.platform === 'linux') assert.equal((await DirectoryBoundary.pin(dir, { requireAnchored: true })).anchored, true)
    else await assert.rejects(DirectoryBoundary.pin(dir, { requireAnchored: true }), /Anchored workspace access/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
