import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PROJECT_DIRS, ProjectWorkspace, projectDirectoryName } from '../../src/storage/workspace.js'

test('ProjectWorkspace 创建项目目录树与 project.json，并原子登记带哈希文件', async () => {
  const base = await mkdtemp(join(tmpdir(), 'forge-workspace-'))
  try {
    const workspace = new ProjectWorkspace(base, 'project-1')
    await workspace.initialize({ name: 'demo', mode: 'clean-room' })
    for (const dir of PROJECT_DIRS) {
      assert.equal((await stat(join(workspace.root, dir))).isDirectory(), true, `${dir} 目录必须存在`)
    }
    const metadata = JSON.parse(await readFile(join(workspace.root, 'project.json'), 'utf8'))
    assert.equal(metadata.id, 'project-1')
    assert.equal(metadata.name, 'demo')
    assert.equal(metadata.mode, 'clean-room')

    const content = '# report\n'
    const written = await workspace.writeFile('reports/report.md', content)
    const expected = createHash('sha256').update(content).digest('hex')
    assert.equal(written.hash, expected)
    assert.equal(written.size, Buffer.byteLength(content))
    assert.equal(await workspace.verifyFile('reports/report.md', expected), true)
    const read = await workspace.readFile('reports/report.md')
    assert.equal(read.content.toString('utf8'), content)
    assert.deepEqual(await workspace.listFiles('reports'), ['reports/report.md'])

    // Tampering is observable: verification returns false instead of trusting the path.
    await writeFile(join(workspace.root, 'reports', 'report.md'), 'tampered')
    assert.equal(await workspace.verifyFile('reports/report.md', expected), false)
    assert.equal(await workspace.verifyFile('reports/report.md', '0'.repeat(64)), false)
  } finally { await rm(base, { recursive: true, force: true }) }
})

test('ProjectWorkspace 拒绝越界、original 写入、符号链接与受保护元数据', async () => {
  const base = await mkdtemp(join(tmpdir(), 'forge-workspace-sec-'))
  try {
    const workspace = new ProjectWorkspace(base, 'project-2')
    await workspace.initialize()
    for (const path of ['../escape.txt', 'reports/../../escape.txt', '/etc/passwd', 'C:/Windows/win.ini', 'reports\\..\\x']) {
      await assert.rejects(() => workspace.writeFile(path, 'x'), `${path} 必须被拒绝`)
    }
    await assert.rejects(() => workspace.writeFile('original/sample.bin', 'x'), /read-only/)
    await assert.rejects(() => workspace.writeFile('ORIGINAL/sample.bin', 'x'), /read-only/)
    await assert.rejects(() => workspace.writeFile('project.json', '{}'), /initialize/)
    await assert.rejects(() => workspace.readFile('../project.json'))
    await assert.rejects(() => workspace.resolvePath('reports/./x'))
    await assert.rejects(() => workspace.listFiles('not-an-area'))
    assert.throws(() => projectDirectoryName('../escape'))
    assert.throws(() => projectDirectoryName('nested/id'))
  } finally { await rm(base, { recursive: true, force: true }) }
})
