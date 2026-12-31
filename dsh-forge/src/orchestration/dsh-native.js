/**
 * DSH-native Forge task executor.
 *
 * Each workflow task runs as a managed child agent under the DSH Agent that
 * called `forge_run`. The child inherits the current DSH preset and its tools,
 * and uses the parent's current model route. No external application or
 * pre-registered external adapter is required.
 *
 * The target DSH version provides `ctx.subagents` with managed activations.
 * When that service is unavailable the adapter fails explicitly instead of
 * pretending that a task ran.
 */

const MAX_DEPENDENCY_BYTES = 128 * 1024
const MAX_OUTPUT_BYTES = 512 * 1024

function truncateUtf8(text, maxBytes) {
  const buffer = Buffer.from(text, 'utf8')
  if (buffer.length <= maxBytes) return text
  return buffer.subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/u, '') + '\n[truncated]'
}

function dependencyText(result) {
  const raw = Buffer.from(result.content).toString('utf8')
  if (result.mediaType === 'application/json') {
    try {
      const value = JSON.parse(raw)
      if (typeof value?.text === 'string') return value.text
    } catch { /* keep the raw artifact text */ }
  }
  return raw
}

/** Build the bounded prompt sent to one DSH child agent. */
export function buildDshNativePrompt(task, dependencyResults = []) {
  if (!task || typeof task.title !== 'string' || typeof task.stage !== 'string' ||
      typeof task.role !== 'string' || typeof task.id !== 'string') {
    throw new Error('Invalid Forge task')
  }
  const base = [
    'You are executing one Forge workflow task inside DSH as a scoped child agent.',
    `Stage: ${task.stage}\nRole: ${task.role}\nTask ID: ${task.id}`,
    task.title,
    'Work only on this task. Use the tools available in your current DSH preset directly. '
      + 'Do not claim unverified facts. When finished, reply with a concise factual result, '
      + 'including any files or artifacts you produced.',
  ].join('\n\n')

  const parts = [base]
  let used = 0
  for (const result of dependencyResults) {
    const remaining = MAX_DEPENDENCY_BYTES - used
    if (remaining <= 0) {
      parts.push('[more dependency results omitted]')
      break
    }
    const raw = dependencyText(result)
    const text = truncateUtf8(raw, remaining)
    const block = `Dependency result from ${result.taskId} (sha256 ${result.hash}):\n${text}`
    used += Buffer.byteLength(block, 'utf8')
    parts.push(block)
  }
  return truncateUtf8(parts.join('\n\n'), MAX_DEPENDENCY_BYTES + 64 * 1024)
}

/** Convert a managed DSH subagent result into a stable, bounded JSON value. */
export function normalizeDshNativeResult(result, { taskId, childId, name }) {
  if (!result || typeof result !== 'object' || !Array.isArray(result.output)) {
    throw new Error('Invalid DSH subagent result')
  }
  if (result.stopReason !== 'completed') {
    const reason = typeof result.diagnostic === 'string' && result.diagnostic.trim() !== ''
      ? ` (${result.diagnostic.trim()})`
      : ''
    throw new Error(`DSH subagent did not complete: ${String(result.stopReason)}${reason}`)
  }
  const text = result.output
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
  if (text.trim() === '') throw new Error('DSH subagent returned no text result')
  return {
    kind: 'dsh-native.result',
    taskId,
    childId,
    name,
    stopReason: 'completed',
    text: truncateUtf8(text, MAX_OUTPUT_BYTES),
  }
}

/**
 * Create the built-in `dsh-native` adapter.
 *
 * `options` carries the live DSH parent Agent set by `forge_run`, plus a
 * `getDependencyResults(taskId)` callback bound to this workflow's store.
 */
export function createDshNativeAdapter({
  subagents,
  providerName = 'spawn',
} = {}) {
  if (!subagents || typeof subagents.startActivation !== 'function' ||
      typeof subagents.getProvider !== 'function') {
    throw new Error('DSH subagents service with managed activations is required')
  }
  if (typeof providerName !== 'string' || providerName.trim() === '') {
    throw new Error('DSH native provider name must be a non-empty string')
  }
  const provider = providerName.trim()

  return {
    requiresCallerAgent: true,

    async execute(task, { signal, context = {} } = {}) {
      const parent = context.parentAgent
      if (!parent || typeof parent !== 'object') {
        throw new Error('DSH native scheduling requires the calling DSH Agent')
      }
      const activeProvider = subagents.getProvider(provider)
      if (!activeProvider) {
        throw new Error(`DSH subagent provider "${provider}" is unavailable`)
      }
      if (signal?.aborted) throw new Error('DSH native task aborted')
      let dependencies = []
      if (typeof context.getDependencyResults === 'function') {
        dependencies = await context.getDependencyResults(task.id)
      }
      const prompt = buildDshNativePrompt(task, dependencies)

      const startController = new AbortController()
      const abortStart = () => startController.abort(signal.reason ?? new Error('DSH native task cancelled'))
      signal?.addEventListener('abort', abortStart, { once: true })
      if (signal?.aborted) abortStart()

      let activation = null
      let cancelPublished = null
      const cancel = () => {
        if (!activation || cancelPublished) return
        cancelPublished = Promise.resolve(activation.dispose()).catch(() => {})
      }
      try {
        activation = await subagents.startActivation({
          provider: provider.trim(),
          label: `forge:${task.stage}`,
          prompt: [{ type: 'text', text: prompt }],
          parent,
          signal: startController.signal,
          delivery: 'caller',
        })
        if (!activation || typeof activation.dispose !== 'function') {
          throw new Error('DSH subagent activation is invalid')
        }
        if (signal?.aborted) cancel()
        else signal?.addEventListener('abort', cancel, { once: true })
        const result = await activation.result
        if (signal?.aborted) throw new Error('DSH native task aborted')
        return normalizeDshNativeResult(result, {
          taskId: task.id,
          childId: String(activation.childId ?? ''),
          name: String(activation.name ?? ''),
        })
      } finally {
        signal?.removeEventListener('abort', abortStart)
        signal?.removeEventListener('abort', cancel)
        if (activation) {
          try { await activation.dispose() } catch { /* result/state already reported */ }
        }
      }
    },

    verify(output, task) {
      return output !== null && typeof output === 'object' &&
        output.kind === 'dsh-native.result' &&
        output.taskId === task.id &&
        typeof output.text === 'string' && output.text.trim() !== ''
    },
  }
}
