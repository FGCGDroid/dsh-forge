import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createContainerBuildAdapter } from '../../src/adapters/container-build.js'

const image = process.env.FORGE_CONTAINER_TEST_IMAGE
if (!image) throw new Error('Set FORGE_CONTAINER_TEST_IMAGE to a locally available pinned Node image')
const root = await mkdtemp(join(tmpdir(), 'forge-real-container-'))
try {
  const buildRoot = join(root, 'build'), studyRoot = join(root, 'study'), app = join(buildRoot, 'app')
  await mkdir(app, { recursive: true })
  await mkdir(studyRoot)
  await writeFile(join(app, 'input.txt'), 'public')
  await writeFile(join(studyRoot, 'private.txt'), 'private')
  const script = [
    "const fs=require('node:fs'), os=require('node:os'), assert=require('node:assert/strict')",
    "assert.equal(fs.readFileSync('/work/input.txt','utf8'),'public')",
    "assert.equal(fs.existsSync('/study/private.txt'),false)",
    "assert.throws(()=>fs.writeFileSync('/etc/forge-test','x'))",
    "assert.throws(()=>fs.writeFileSync('/work/write-attempt','x'))",
    "assert.ok(Object.values(os.networkInterfaces()).flat().every(x=>x.internal))",
    "fs.writeFileSync('/out/output.txt','verified')",
  ].join(';')
  const adapter = createContainerBuildAdapter({
    image, buildRoot, studyRoot, authorize: () => true,
    operations: { test: [process.env.FORGE_CONTAINER_NODE_PATH ?? '/usr/local/bin/node', '-e', script] },
  })
  assert.equal((await adapter.healthCheck()).available, true)
  const result = await adapter.execute('test')
  assert.equal(result.exitCode, 0, result.stderr)
  assert.equal(adapter.verify(result), true)
  assert.ok(result.artifacts.some((artifact) => artifact.path === 'output.txt' && artifact.size === 8))
  console.log('Local container isolation smoke test passed')
} finally { await rm(root, { recursive: true, force: true }) }
