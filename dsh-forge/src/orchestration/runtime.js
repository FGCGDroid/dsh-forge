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
}

/** Run ready tasks until none remain. Adapter selection is supplied by the caller. */
export async function runReadyTasks({ store, project, registry, selectAdapter, authorize, concurrency = 2 }) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 32) throw new Error('Invalid concurrency')
  if (typeof authorize !== 'function') throw new Error('An authorization function is required')
  const results = []
  async function worker() {
    for (;;) {
      const task = store.claim(project)
      if (!task) return
      try {
        const adapterName = selectAdapter(task)
        const adapter = registry.get(adapterName)
        if (await authorize({ project, task, adapterName }) !== true) throw new Error('Execution denied')
        const output = await adapter.execute(task)
        if (await adapter.verify(output, task) !== true) throw new Error('Artifact verification failed')
        const hash = store.putArtifact(project, JSON.stringify(output), 'application/json')
        store.finish(project, task.id, task.token, true, hash)
        results.push({ id: task.id, state: 'succeeded', hash })
      } catch (error) {
        // A lost lease must never be reported as a successful transition.
        try {
          store.finish(project, task.id, task.token, false)
          results.push({ id: task.id, state: 'failed', error: String(error.message ?? error) })
        } catch (transitionError) {
          results.push({ id: task.id, state: 'uncommitted', error: String(transitionError.message ?? transitionError) })
        }
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return results
}
