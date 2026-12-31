import { decide } from '../security/policy.js'

/** Bind approval to the project, task, adapter and attempt. The caller owns approval storage. */
export function createPolicyAuthorizer(findApproval = () => null) {
  return async ({ project, task, adapterName }) => {
    const scope = { project, taskId: task.id, adapterName, attempt: task.attempt }
    const approval = await findApproval(scope)
    return decide({ action: 'adapter.execute', capability: 'EXECUTE', scope, approval }).decision === 'ALLOW'
  }
}

/** In-process executor for explicitly registered, trusted adapters. */
export class AdapterRegistry {
  #adapters = new Map()
  register(name, adapter) {
    if (typeof name !== 'string' || !name || this.#adapters.has(name) ||
        typeof adapter?.execute !== 'function' || typeof adapter?.verify !== 'function') {
      throw new Error('Invalid or duplicate adapter')
    }
    this.#adapters.set(name, adapter)
  }
  get(name) {
    const adapter = this.#adapters.get(name)
    if (!adapter) throw new Error(`Unregistered adapter: ${name}`)
    return adapter
  }
  has(name) {
    return this.#adapters.has(name)
  }
}

/** Run ready tasks until none remain. Adapter selection is supplied by the caller. */
export async function runReadyTasks({ store, project, registry, selectAdapter, authorize, concurrency = 2,
  timeoutMs = 55000, signal, taskIds, maxExecutions = 1000, maxAttempts = 1, shouldRetry, context, prepareTask }) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 32) throw new Error('Invalid concurrency')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) throw new Error('Invalid timeout')
  if (typeof authorize !== 'function') throw new Error('An authorization function is required')
  if (!Number.isSafeInteger(maxExecutions) || maxExecutions < 1 || maxExecutions > 100000 ||
      !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 100 ||
      (shouldRetry !== undefined && typeof shouldRetry !== 'function')) throw new Error('Invalid execution budget')
  const results = []
  let executions = 0
  async function worker() {
    for (;;) {
      if (signal?.aborted || executions >= maxExecutions) return
      const task = store.claim(project, timeoutMs + 5000, taskIds)
      if (!task) return
      executions++
      const controller = new AbortController()
      const forwardAbort = () => controller.abort(new Error('Run cancelled'))
      signal?.addEventListener('abort', forwardAbort, { once: true })
      if (signal?.aborted) forwardAbort()
      const timer = setTimeout(() => controller.abort(new Error('Execution timed out')), timeoutMs)
      const heartbeat = setInterval(() => {
        try { store.heartbeat(project, task.id, task.token, timeoutMs + 5000) }
        catch (error) { controller.abort(error) }
      }, Math.min(15000, Math.max(1000, Math.floor(timeoutMs / 2))))
      heartbeat.unref?.()
      let authorized = false
      try {
        const adapterTask = typeof prepareTask === 'function' ? await prepareTask(task) : task
        const adapterName = selectAdapter(adapterTask)
        const adapter = registry.get(adapterName)
        if (await authorize({ project, task, adapterName }) !== true) throw new Error('Execution denied')
        authorized = true
        if (controller.signal.aborted) throw controller.signal.reason
        const aborted = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }))
        const execute = async () => {
          const output = await adapter.execute(adapterTask, { signal: controller.signal, context })
          if (await adapter.verify(output, adapterTask) !== true) throw new Error('Artifact verification failed')
          return output
        }
        const output = await Promise.race([execute(), aborted])
        if (controller.signal.aborted) throw controller.signal.reason
        const hash = store.complete(project, task.id, task.token, JSON.stringify(output), 'application/json')
        results.push({ id: task.id, state: 'succeeded', hash })
      } catch (error) {
        // A lost lease must never be reported as a successful transition.
        try {
          if (signal?.aborted) {
            store.pause(project, task.id, task.token)
            results.push({ id: task.id, state: 'paused' })
          } else {
            store.finish(project, task.id, task.token, false)
            let retry = false
            if (authorized && !controller.signal.aborted && task.attempt < maxAttempts && shouldRetry) {
              try { retry = await shouldRetry(error, task) === true } catch { /* Fail closed. */ }
            }
            if (retry) {
              store.requeue(project, task.id, maxAttempts)
              results.push({ id: task.id, state: 'retrying', error: String(error.message ?? error) })
            } else results.push({ id: task.id, state: 'failed', error: String(error.message ?? error) })
          }
        } catch (transitionError) {
          results.push({ id: task.id, state: 'uncommitted', error: String(transitionError.message ?? transitionError) })
        }
      } finally {
        clearTimeout(timer)
        clearInterval(heartbeat)
        signal?.removeEventListener('abort', forwardAbort)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return results
}
