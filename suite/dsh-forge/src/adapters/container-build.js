import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, lstat, mkdtemp, readdir, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const contains = (root, path) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const DEFAULT_ARTIFACT_TYPES = Object.freeze(['.json', '.txt', '.log', '.xml', '.md', '.csv'])
const MEDIA_TYPES = Object.freeze({
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.xml': 'application/xml',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
})

// Reject links and special files before exposing the application directory to the container.
async function inspectTree(root) {
  const pending = [root]
  let count = 0
  while (pending.length) {
    const path = pending.pop(), info = await lstat(path)
    if (++count > 20000) throw new Error('Workspace entry limit exceeded')
    if (info.isSymbolicLink() || (!info.isDirectory() && (!info.isFile() || info.nlink > 1))) {
      throw new Error('Workspace links and special files are forbidden')
    }
    if (info.isDirectory()) for (const entry of await readdir(path, { withFileTypes: true })) {
      pending.push(path + sep + entry.name)
    }
  }
}

/**
 * Host-side artifact verification. Never trust container-reported metadata:
 * enumerate the exported tree with lstat, reject links/special files and
 * over-budget entries, then hash every allowed regular file.
 */
export async function verifyArtifacts(root, limits = {}) {
  const maxBytes = limits.maxArtifactBytes ?? 8 * 1024 * 1024
  const maxTotalBytes = limits.maxArtifactTotalBytes ?? 32 * 1024 * 1024
  const maxFiles = limits.maxArtifactFiles ?? 200
  const allowed = limits.allowedArtifactTypes ?? DEFAULT_ARTIFACT_TYPES
  const contentPolicy = limits.validateArtifactContent
  if (contentPolicy !== undefined && typeof contentPolicy !== 'function') {
    throw new Error('validateArtifactContent must be a function')
  }
  const rootReal = await realpath(root)
  const rootInfo = await lstat(rootReal)
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error('Invalid artifact output directory')
  const pending = [rootReal]
  const manifest = []
  let files = 0
  let total = 0
  while (pending.length) {
    const path = pending.pop()
    const info = await lstat(path)
    if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile()) || (info.isFile() && info.nlink > 1)) {
      throw new Error('Artifact links and special files are forbidden')
    }
    if (info.isDirectory()) {
      for (const entry of await readdir(path, { withFileTypes: true })) pending.push(join(path, entry.name))
      continue
    }
    files += 1
    if (files > maxFiles) throw new Error('Artifact file count limit exceeded')
    if (info.size > maxBytes) throw new Error('Artifact file size limit exceeded')
    total += info.size
    if (total > maxTotalBytes) throw new Error('Artifact total size limit exceeded')
    const extension = extname(path).toLowerCase()
    if (!allowed.includes(extension)) throw new Error(`Artifact type is not allowed: ${extension || '(none)'}`)
    const bytes = await readFile(path)
    if (bytes.length !== info.size) throw new Error('Artifact changed during export')
    const relativePath = relative(rootReal, path).split(sep).join('/')
    const mediaType = MEDIA_TYPES[extension] ?? 'application/octet-stream'
    const digest = sha256(bytes)
    if (contentPolicy !== undefined) {
      const verdict = await contentPolicy({
        path: relativePath, size: bytes.length, sha256: digest, mediaType, content: bytes,
      })
      if (verdict !== true && !(verdict && verdict.ok === true)) {
        throw new Error('Artifact content policy rejected: ' + relativePath)
      }
    }
    manifest.push({
      path: relativePath,
      size: bytes.length,
      sha256: digest,
      mediaType,
      ...(limits.includeContent === true ? { content: bytes } : {}),
    })
  }
  manifest.sort((a, b) => a.path.localeCompare(b.path))
  return manifest
}

/** Run host-defined build checks in a local, network-disabled container. */
export function createContainerBuildAdapter({ image, buildRoot, studyRoot, operations, authorize,
  dockerPath = 'docker', timeoutMs = 120000, maxOutputBytes = 1024 * 1024,
  invoke = (file, args, options) => exec(file, args, options), audit = async () => {},
  artifactRoot = tmpdir(), maxArtifactBytes = 8 * 1024 * 1024,
  maxArtifactTotalBytes = 32 * 1024 * 1024, maxArtifactFiles = 200,
  allowedArtifactTypes = DEFAULT_ARTIFACT_TYPES, validateArtifactContent }) {
  if (typeof image !== 'string' || !/^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image) ||
      typeof authorize !== 'function' || typeof audit !== 'function' || !operations || typeof operations !== 'object' ||
      typeof buildRoot !== 'string' || typeof studyRoot !== 'string' || typeof artifactRoot !== 'string' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000 ||
      !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1024 || maxOutputBytes > 16 * 1024 * 1024 ||
      !Number.isSafeInteger(maxArtifactBytes) || maxArtifactBytes < 1 || maxArtifactBytes > 256 * 1024 * 1024 ||
      !Number.isSafeInteger(maxArtifactTotalBytes) || maxArtifactTotalBytes < maxArtifactBytes ||
      maxArtifactTotalBytes > 1024 * 1024 * 1024 ||
      !Number.isSafeInteger(maxArtifactFiles) || maxArtifactFiles < 1 || maxArtifactFiles > 10000) {
    throw new Error('Pinned image, operations, authorization and valid limits are required')
  }
  if (!Array.isArray(allowedArtifactTypes) || allowedArtifactTypes.length === 0 ||
      allowedArtifactTypes.some((item) => typeof item !== 'string' || !/^\.[a-z0-9]{1,16}$/.test(item))) {
    throw new Error('allowedArtifactTypes must be a non-empty list of lowercase extensions')
  }
  const allowedTypes = [...allowedArtifactTypes]
  if (validateArtifactContent !== undefined && typeof validateArtifactContent !== 'function') {
    throw new Error('validateArtifactContent must be a function')
  }
  const contentPolicy = validateArtifactContent ?? (({ content }) => !content.includes(0))
  const pendingArtifacts = new Map()
  const commands = new Map()
  for (const [name, argv] of Object.entries(operations)) {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(name) || !Array.isArray(argv) || !argv.length ||
        !/^\/[a-zA-Z0-9_./-]+$/.test(argv[0]) ||
        argv.some(arg => typeof arg !== 'string' || arg.includes('\0') || arg.length > 4096)) {
      throw new Error('Invalid fixed build operation')
    }
    commands.set(name, [...argv])
  }
  if (!commands.size) throw new Error('At least one build operation is required')
  const endpoint = process.platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock'
  // Do not inherit Docker contexts, remote endpoints, credentials or user-supplied environment.
  const env = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR'].filter(k => process.env[k]).map(k => [k, process.env[k]]))
  const run = (args, signal, duration = Math.min(timeoutMs, 30000)) => invoke(dockerPath, ['--host', endpoint, ...args], {
    windowsHide: true, shell: false, env, maxBuffer: maxOutputBytes, timeout: duration, ...(signal ? { signal } : {}),
  })
  async function workspace() {
    const [build, study] = await Promise.all([realpath(buildRoot), realpath(studyRoot)])
    const app = await realpath(build + sep + 'app')
    const appInfo = await lstat(build + sep + 'app')
    if (!appInfo.isDirectory() || appInfo.isSymbolicLink() || !contains(build, app) ||
        contains(app, study) || contains(study, app) || app.includes(',')) throw new Error('Invalid isolated workspace')
    await inspectTree(app)
    return app
  }
  return {
    id: 'container-build',
    cancelSupported: false,
    capabilities: [...commands.keys()],
    describeCapabilities() {
      return {
        execute: true, verify: true, cancel: false, collectArtifacts: true,
        shutdown: true, healthCheck: true,
      }
    },
    async healthCheck() {
      try {
        await run(['version', '--format', '{{.Server.Version}}'])
        const inspected = await run(['image', 'inspect', '--format', '{{.Id}}', image])
        const expected = image.slice(image.lastIndexOf('@sha256:') + '@sha256:'.length)
        const observed = String(inspected?.stdout ?? '').trim()
        if (observed !== 'sha256:' + expected && observed !== expected) {
          throw new Error('Container image digest mismatch')
        }
        return { available: true }
      } catch { return { available: false } }
    },
    verify(output) {
      return output !== null && typeof output === 'object' && output.exitCode === 0 &&
        Array.isArray(output.artifacts) && output.artifacts.every((item) =>
          typeof item?.path === 'string' && !item.path.includes('..') && /^[a-f0-9]{64}$/.test(item.sha256 ?? '') &&
          Number.isSafeInteger(item.size) && item.size >= 0)
    },
    async collectArtifacts(executionId) {
      if (typeof executionId !== 'string' || executionId === '') return []
      const entries = pendingArtifacts.get(executionId)
      if (entries === undefined) return []
      pendingArtifacts.delete(executionId)
      return entries.map((item) => ({
        name: item.path, mediaType: item.mediaType, content: item.content,
      }))
    },
    async shutdown() {
      const cleared = pendingArtifacts.size
      pendingArtifacts.clear()
      return { cleared }
    },
    async execute(operation, { signal, execution } = {}) {
      const argv = commands.get(operation)
      const executionId = typeof execution?.executionId === 'string' ? execution.executionId : null
      if (!argv || await authorize({
        operation, image, buildRoot, studyRoot,
        argv: [...argv], argvHash: sha256(JSON.stringify(argv)),
      }) !== true) throw new Error('Build operation denied')
      if (signal?.aborted) throw new Error('Build operation aborted')
      const app = await workspace()
      const artifactBase = await realpath(artifactRoot)
      const baseInfo = await lstat(artifactBase)
      if (!baseInfo.isDirectory() || baseInfo.isSymbolicLink()) throw new Error('Invalid artifact root')
      const outputDir = await mkdtemp(join(artifactBase, 'forge-out-'))
      if (outputDir.includes(',') || contains(app, outputDir)) {
        await rm(outputDir, { recursive: true, force: true })
        throw new Error('Invalid isolated output directory')
      }
      // The container UID (65532) must be able to write only this dedicated export directory.
      try { await chmod(outputDir, 0o777) } catch { /* Windows bind mounts use host ACLs */ }
      const name = 'forge-build-' + randomUUID()
      const timeout = AbortSignal.timeout(timeoutMs)
      const active = signal ? AbortSignal.any([signal, timeout]) : timeout
      let created = false
      let attempted = false
      const record = async (event, detail = {}) => {
        try { await audit({ adapter: 'container-build', event, operation, name, ...detail }) } catch { /* audit must not hide the build result */ }
      }
      try {
        const secondVerdict = await authorize({
          operation, image, buildRoot, studyRoot, argv: [...argv],
          argvHash: sha256(JSON.stringify(argv)), outputDirectory: outputDir,
        })
        if (secondVerdict !== true) {
          await record('authorization_denied', { stage: 'post-workspace' })
          throw new Error('Build operation denied')
        }
        attempted = true
        await run(['create', '--name', name, '--label', 'forge.managed=' + name, '--pull=never', '--network=none', '--read-only', '--cap-drop=ALL',
          '--security-opt=no-new-privileges', '--pids-limit=128', '--memory=1g', '--cpus=2', '--user=65532:65532',
          '--tmpfs', '/tmp:rw,noexec,nosuid,size=128m',
          '--mount', 'type=bind,source=' + app + ',target=/work,readonly',
          '--mount', 'type=bind,source=' + outputDir + ',target=/out',
          '--workdir=/work', '--entrypoint', argv[0], image, ...argv.slice(1)], active)
        created = true
        await record('created')
        let output
        try {
          output = await run(['start', '--attach', name], active, timeoutMs)
          await record('started')
        }
        catch (error) {
          await record('start_failed', { error: String(error?.message ?? error) })
          if (active.aborted || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || error.killed) throw error
          output = { stdout: error.stdout ?? '', stderr: error.stderr ?? '' }
        }
        const state = await run(['inspect', '--format', '{{json .State}}', name], active)
        const status = JSON.parse(String(state.stdout))
        const exitCode = status.ExitCode
        if (status.Status !== 'exited' || status.Error || !Number.isSafeInteger(exitCode) || exitCode < 0) {
          throw new Error('Invalid container exit status')
        }
        await record('exited', { exitCode })
        // Only successful builds export artifacts. Verification is entirely host-side.
        const verifiedArtifacts = exitCode === 0 ? await verifyArtifacts(outputDir, {
          maxArtifactBytes, maxArtifactTotalBytes, maxArtifactFiles, allowedArtifactTypes: allowedTypes,
          validateArtifactContent: contentPolicy, includeContent: true,
        }) : []
        const artifacts = verifiedArtifacts.map(({ content: _content, ...item }) => item)
        if (executionId !== null && verifiedArtifacts.length > 0) {
          pendingArtifacts.set(executionId, verifiedArtifacts)
        }
        if (exitCode === 0) await record('artifacts_verified', { count: artifacts.length })
        return { exitCode, stdout: String(output.stdout), stderr: String(output.stderr), artifacts }
      } finally {
        let cleanupError = null
        // The container name is generated locally and is never supplied by a caller.
        if (attempted) {
          try {
            await run(['rm', '--force', '--volumes', name])
            await record('cleanup', { ok: true })
          }
          catch (error) {
            cleanupError = error
            await record('cleanup_failed', { error: String(error?.message ?? error) })
          }
        }
        try {
          await rm(outputDir, { recursive: true, force: true })
          await record('output_cleanup', { ok: true })
        }
        catch (error) {
          cleanupError ??= error
          await record('output_cleanup_failed', { error: String(error?.message ?? error) })
        }
        if (cleanupError && created) throw new Error('Container cleanup failed: ' + name, { cause: cleanupError })
      }
    },
  }
}
