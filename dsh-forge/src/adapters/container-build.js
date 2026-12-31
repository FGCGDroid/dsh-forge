import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, relative, sep } from 'node:path'

const exec = promisify(execFile)
const contains = (root, path) => {
  const rel = relative(root, path)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
}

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

/** Run host-defined build checks in a local, network-disabled container. */
export function createContainerBuildAdapter({ image, buildRoot, studyRoot, operations, authorize,
  dockerPath = 'docker', timeoutMs = 120000, maxOutputBytes = 1024 * 1024,
  invoke = (file, args, options) => exec(file, args, options) }) {
  if (typeof image !== 'string' || !/^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/.test(image) ||
      typeof authorize !== 'function' || !operations || typeof operations !== 'object' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000 ||
      !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1024 || maxOutputBytes > 16 * 1024 * 1024) {
    throw new Error('Pinned image, operations, authorization and valid limits are required')
  }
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
    capabilities: [...commands.keys()],
    async healthCheck() {
      try {
        await run(['version', '--format', '{{.Server.Version}}'])
        await run(['image', 'inspect', '--format', '{{.Id}}', image])
        return { available: true }
      } catch { return { available: false } }
    },
    async execute(operation, { signal } = {}) {
      const argv = commands.get(operation)
      if (!argv || await authorize({ operation, image, buildRoot, studyRoot }) !== true) throw new Error('Build operation denied')
      if (signal?.aborted) throw new Error('Build operation aborted')
      const app = await workspace()
      const name = 'forge-build-' + randomUUID()
      const timeout = AbortSignal.timeout(timeoutMs)
      const active = signal ? AbortSignal.any([signal, timeout]) : timeout
      let created = false
      try {
        await run(['create', '--name', name, '--pull=never', '--network=none', '--read-only', '--cap-drop=ALL',
          '--security-opt=no-new-privileges', '--pids-limit=128', '--memory=1g', '--cpus=2', '--user=65532:65532',
          '--tmpfs', '/tmp:rw,noexec,nosuid,size=128m', '--mount', 'type=bind,source=' + app + ',target=/work',
          '--workdir=/work', '--entrypoint', argv[0], image, ...argv.slice(1)], active)
        created = true
        let output
        try { output = await run(['start', '--attach', name], active, timeoutMs) }
        catch (error) {
          if (active.aborted || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' || error.killed) throw error
          output = { stdout: error.stdout ?? '', stderr: error.stderr ?? '' }
        }
        const state = await run(['inspect', '--format', '{{json .State}}', name], active)
        const status = JSON.parse(String(state.stdout))
        const exitCode = status.ExitCode
        if (status.Status !== 'exited' || status.Error || !Number.isSafeInteger(exitCode) || exitCode < 0) {
          throw new Error('Invalid container exit status')
        }
        return { exitCode, stdout: String(output.stdout), stderr: String(output.stderr) }
      } finally {
        // The container name is generated locally and is never supplied by a caller.
        try { await run(['rm', '--force', '--volumes', name]) }
        catch (error) {
          if (created) throw new Error('Container cleanup failed: ' + name, { cause: error })
        }
      }
    },
  }
}
