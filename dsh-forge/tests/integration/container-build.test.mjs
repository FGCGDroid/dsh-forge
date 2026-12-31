import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, link } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContainerBuildAdapter } from '../../src/adapters/container-build.js'

const image = 'example/build@sha256:' + 'a'.repeat(64)
async function fixture(fn) {
  const root = await mkdtemp(join(tmpdir(), 'forge-container-'))
  try {
    const buildRoot = join(root, 'build'), studyRoot = join(root, 'study')
    await mkdir(join(buildRoot, 'app'), { recursive: true })
    await mkdir(studyRoot)
    await writeFile(join(buildRoot, 'app', 'test.js'), 'export const ok = true')
    await fn({ buildRoot, studyRoot })
  } finally { await rm(root, { recursive: true, force: true }) }
}

test('container checks use a pinned local image, restricted mount and cleanup', () => fixture(async paths => {
  const calls = []
  const adapter = createContainerBuildAdapter({ ...paths, image, operations: { test: ['/usr/bin/node', '--test'] },
    authorize: () => true,
    async invoke(file, args, options) {
      calls.push({ file, args, options })
      if (args.includes('inspect') && args.includes('{{json .State}}')) {
        return { stdout: JSON.stringify({ Status: 'exited', ExitCode: 0, Error: '' }) }
      }
      return { stdout: 'ok', stderr: '' }
    },
  })
  assert.deepEqual(await adapter.execute('test'), { exitCode: 0, stdout: 'ok', stderr: '' })
  const create = calls.find(c => c.args.includes('create'))
  for (const flag of ['--network=none', '--read-only', '--cap-drop=ALL', '--pull=never', '--user=65532:65532']) {
    assert.ok(create.args.includes(flag))
  }
  assert.equal(create.options.shell, false)
  assert.ok(!create.args.join(' ').includes(paths.studyRoot))
  assert.ok(calls.at(-1).args.includes('rm'))
  await assert.rejects(adapter.execute('unknown'), /denied/)
}))

test('denial, linked files and failed execution cannot bypass cleanup', () => fixture(async paths => {
  const calls = []
  const options = { ...paths, image, operations: { test: ['/usr/bin/node', '--test'] },
    authorize: () => true,
    async invoke(_file, args) {
      calls.push(args)
      if (args.includes('start')) throw Object.assign(new Error('timeout'), { killed: true })
      return { stdout: '', stderr: '' }
    },
  }
  await assert.rejects(createContainerBuildAdapter({ ...options, authorize: () => false }).execute('test'), /denied/)
  assert.equal(calls.length, 0)
  await assert.rejects(createContainerBuildAdapter(options).execute('test'), /timeout/)
  assert.ok(calls.at(-1).includes('rm'))
  await writeFile(join(paths.studyRoot, 'private'), 'private')
  await link(join(paths.studyRoot, 'private'), join(paths.buildRoot, 'app', 'linked'))
  const previous = calls.length
  await assert.rejects(createContainerBuildAdapter(options).execute('test'), /links/)
  assert.equal(calls.length, previous)
}))

test('unpinned images and arbitrary commands are rejected', () => {
  assert.throws(() => createContainerBuildAdapter({ image: 'node:latest', authorize: () => true,
    operations: { test: ['/usr/bin/node'] } }), /Pinned/)
  assert.throws(() => createContainerBuildAdapter({ image, authorize: () => true,
    operations: { test: ['node'] } }), /operation/)
})
