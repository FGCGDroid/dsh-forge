import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readdir, writeFile, rm, link } from 'node:fs/promises'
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
  const audit = []
  const adapter = createContainerBuildAdapter({ ...paths, image, operations: { test: ['/usr/bin/node', '--test'] },
    authorize: () => true,
    audit: async (event) => { audit.push(event) },
    async invoke(file, args, options) {
      calls.push({ file, args, options })
      if (args.includes('create')) {
        const mount = args.find((arg) => arg.startsWith('type=bind') && arg.includes('target=/out'))
        const source = /source=([^,]+)/.exec(mount ?? '')?.[1]
        if (source) await writeFile(join(source, 'result.json'), '{"ok":true}')
      }
      if (args.includes('inspect') && args.includes('{{json .State}}')) {
        return { stdout: JSON.stringify({ Status: 'exited', ExitCode: 0, Error: '' }) }
      }
      return { stdout: 'ok', stderr: '' }
    },
  })
  const result = await adapter.execute('test', { execution: { executionId: 'exec-1' } })
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, 'ok')
  assert.equal(result.stderr, '')
  assert.equal(result.artifacts.length, 1)
  assert.equal(result.artifacts[0].path, 'result.json')
  assert.equal(result.artifacts[0].size, 11)
  assert.equal(result.artifacts[0].sha256,
    createHash('sha256').update('{"ok":true}').digest('hex'))
  assert.equal(result.artifacts[0].content, undefined)
  assert.equal(adapter.verify(result), true)
  assert.equal(adapter.verify({ ...result, exitCode: 1 }), false)
  const collected = await adapter.collectArtifacts('exec-1')
  assert.equal(collected.length, 1)
  assert.equal(collected[0].name, 'result.json')
  assert.equal(collected[0].content.toString('utf8'), '{"ok":true}')
  assert.deepEqual(await adapter.collectArtifacts('exec-1'), [], 'artifact handoff is consumed once')
  const create = calls.find(c => c.args.includes('create'))
  for (const flag of ['--network=none', '--read-only', '--cap-drop=ALL', '--pull=never', '--user=65532:65532']) {
    assert.ok(create.args.includes(flag))
  }
  assert.equal(create.options.shell, false)
  assert.ok(!create.args.join(' ').includes(paths.studyRoot))
  const mounts = create.args.filter((arg) => arg.startsWith('type=bind'))
  assert.equal(mounts.length, 2)
  assert.ok(mounts.some((arg) => arg.includes('target=/work,readonly')))
  assert.ok(mounts.some((arg) => arg.includes('target=/out') && !arg.includes('readonly')))
  assert.ok(!mounts.some((arg) => arg.includes('docker.sock')))
  assert.ok(audit.some((event) => event.event === 'artifacts_verified' && event.count === 1))
  assert.ok(audit.some((event) => event.event === 'cleanup' && event.ok === true))
  assert.ok(audit.some((event) => event.event === 'output_cleanup' && event.ok === true))
  assert.ok(calls.at(-1).args.includes('rm'))
  await assert.rejects(adapter.execute('unknown'), /denied/)
}))

test('denial, linked files and failed execution cannot bypass cleanup', () => fixture(async paths => {
  const calls = []
  const audit = []
  const options = { ...paths, image, operations: { test: ['/usr/bin/node', '--test'] },
    authorize: () => true,
    audit: async (event) => { audit.push(event) },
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

test('container artifact export rejects disallowed types and oversize files, then cleans the output directory', () => fixture(async paths => {
  for (const testCase of [
    { name: 'bad type', file: 'payload.exe', content: 'MZ', pattern: /not allowed/ },
    { name: 'oversize', file: 'huge.json', content: 'x'.repeat(100), pattern: /size limit/ },
    { name: 'binary disguised as text', file: 'binary.json', content: Buffer.from([0, 1, 2]), pattern: /content policy/ },
  ]) {
    let outputDir = null
    const audit = []
    const adapter = createContainerBuildAdapter({
      ...paths, image, operations: { test: ['/usr/bin/node', '--test'] },
      authorize: () => true, allowedArtifactTypes: ['.json'],
      maxArtifactBytes: 32, maxArtifactTotalBytes: 32, maxArtifactFiles: 2,
      audit: async (event) => { audit.push(event) },
      async invoke(_file, args) {
        if (args.includes('create')) {
          const mount = args.find((arg) => arg.startsWith('type=bind') && arg.includes('target=/out'))
          outputDir = /source=([^,]+)/.exec(mount ?? '')?.[1]
          await writeFile(join(outputDir, testCase.file), testCase.content)
          return { stdout: '', stderr: '' }
        }
        if (args.includes('inspect') && args.includes('{{json .State}}')) {
          return { stdout: JSON.stringify({ Status: 'exited', ExitCode: 0, Error: '' }) }
        }
        return { stdout: 'ok', stderr: '' }
      },
    })
    await assert.rejects(adapter.execute('test'), testCase.pattern, testCase.name)
    assert.ok(outputDir && existsSync(outputDir) === false, 'rejected output must be cleaned')
    assert.ok(audit.some((event) => event.event === 'output_cleanup' && event.ok === true))
    assert.equal(audit.some((event) => event.event === 'artifacts_verified'), false)
  }
}))

test('authorization is rechecked after workspace/output preparation and denial leaves no container or files', () => fixture(async paths => {
  const artifactRoot = join(paths.buildRoot, 'outbase')
  await mkdir(artifactRoot)
  let authorizationCalls = 0
  let invokeCalls = 0
  const audit = []
  const adapter = createContainerBuildAdapter({
    ...paths, image, artifactRoot, operations: { test: ['/usr/bin/node', '--test'] },
    authorize() { authorizationCalls += 1; return authorizationCalls === 1 },
    audit: async (event) => { audit.push(event) },
    async invoke() { invokeCalls += 1; return { stdout: '', stderr: '' } },
  })
  await assert.rejects(adapter.execute('test'), /denied/)
  assert.equal(authorizationCalls, 2)
  assert.equal(invokeCalls, 0)
  assert.deepEqual(await readdir(artifactRoot), [])
  assert.ok(audit.some((event) => event.event === 'authorization_denied' && event.stage === 'post-workspace'))
  assert.ok(audit.some((event) => event.event === 'output_cleanup' && event.ok === true))
}))

test('created container that cannot be removed reports failure, audits it, and still removes exported files', () => fixture(async paths => {
  let outputDir = null
  const audit = []
  const adapter = createContainerBuildAdapter({
    ...paths, image, operations: { test: ['/usr/bin/node', '--test'] },
    authorize: () => true, audit: async (event) => { audit.push(event) },
    async invoke(_file, args) {
      if (args.includes('create')) {
        const mount = args.find((arg) => arg.startsWith('type=bind') && arg.includes('target=/out'))
        outputDir = /source=([^,]+)/.exec(mount ?? '')?.[1]
        return { stdout: '', stderr: '' }
      }
      if (args.includes('rm')) throw new Error('simulated docker rm failure')
      if (args.includes('inspect') && args.includes('{{json .State}}')) {
        return { stdout: JSON.stringify({ Status: 'exited', ExitCode: 0, Error: '' }) }
      }
      return { stdout: 'ok', stderr: '' }
    },
  })
  await assert.rejects(adapter.execute('test'), /Container cleanup failed/)
  assert.ok(audit.some((event) => event.event === 'cleanup_failed'))
  assert.ok(audit.some((event) => event.event === 'output_cleanup' && event.ok === true))
  assert.ok(outputDir && existsSync(outputDir) === false)
}))

test('unpinned images and arbitrary commands are rejected', () => {
  assert.throws(() => createContainerBuildAdapter({ image: 'node:latest', authorize: () => true,
    operations: { test: ['/usr/bin/node'] } }), /Pinned/)
  assert.throws(() => createContainerBuildAdapter({ image, authorize: () => true,
    operations: { test: ['node'] } }), /operation/)
})
