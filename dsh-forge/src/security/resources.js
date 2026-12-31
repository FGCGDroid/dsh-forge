/**
 * In-process resource scheduling and workspace write locks (FORGE 2.0 §6).
 *
 * These bounds coordinate workflows that share one ForgeService process. They
 * are not an OS/container sandbox and do not provide cross-process locking.
 */

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''
const abortError = () => Object.assign(new Error('Resource acquisition aborted'), {
  name: 'AbortError', code: 'ABORT_ERR',
})

/** Stages whose adapter may write the project workspace; serialized per project. */
export const DEFAULT_WRITE_STAGES = Object.freeze(['build', 'edit', 'apply', 'fix', 'deliver', 'check'])

export class ResourceScheduler {
  #maxConcurrent
  #maxPerProject
  #activeTotal = 0
  #activeByProject = new Map()
  #waiters = []

  constructor({ maxConcurrent = 32, maxPerProject = 4 } = {}) {
    if (!Number.isSafeInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 256) {
      throw new Error('maxConcurrentTasks must be an integer between 1 and 256')
    }
    if (!Number.isSafeInteger(maxPerProject) || maxPerProject < 1 || maxPerProject > maxConcurrent) {
      throw new Error('maxProjectTasks must be an integer between 1 and maxConcurrentTasks')
    }
    this.#maxConcurrent = maxConcurrent
    this.#maxPerProject = maxPerProject
  }

  hasCapacity(project) {
    return this.#activeTotal < this.#maxConcurrent &&
      (this.#activeByProject.get(project) ?? 0) < this.#maxPerProject
  }

  #take(project) {
    this.#activeTotal++
    this.#activeByProject.set(project, (this.#activeByProject.get(project) ?? 0) + 1)
  }

  #lease(project) {
    let released = false
    return {
      project,
      get released() { return released },
      release: () => {
        if (released) return false
        released = true
        this.#activeTotal--
        const next = (this.#activeByProject.get(project) ?? 1) - 1
        if (next <= 0) this.#activeByProject.delete(project)
        else this.#activeByProject.set(project, next)
        this.#drain()
        return true
      },
    }
  }

  #drain() {
    for (let index = 0; index < this.#waiters.length;) {
      const waiter = this.#waiters[index]
      if (waiter.signal?.aborted) {
        this.#waiters.splice(index, 1)
        waiter.cleanup()
        waiter.reject(waiter.signal.reason ?? abortError())
        continue
      }
      if (!this.hasCapacity(waiter.project)) { index++; continue }
      this.#waiters.splice(index, 1)
      waiter.cleanup()
      this.#take(waiter.project)
      waiter.resolve(this.#lease(waiter.project))
    }
  }

  async acquire(project, { signal } = {}) {
    if (!nonEmpty(project)) throw new Error('A resource project key is required')
    if (signal?.aborted) throw signal.reason ?? abortError()
    if (this.hasCapacity(project)) {
      this.#take(project)
      return this.#lease(project)
    }
    return new Promise((resolve, reject) => {
      const waiter = { project, signal, resolve, reject, cleanup: () => {} }
      if (signal) {
        const onAbort = () => {
          const index = this.#waiters.indexOf(waiter)
          if (index >= 0) this.#waiters.splice(index, 1)
          waiter.cleanup()
          reject(signal.reason ?? abortError())
        }
        signal.addEventListener('abort', onAbort, { once: true })
        waiter.cleanup = () => signal.removeEventListener('abort', onAbort)
      }
      this.#waiters.push(waiter)
    })
  }

  snapshot() {
    const activeByProject = Object.fromEntries([...this.#activeByProject.entries()].sort(([a], [b]) => a.localeCompare(b)))
    const waitingByProject = {}
    for (const waiter of this.#waiters) {
      waitingByProject[waiter.project] = (waitingByProject[waiter.project] ?? 0) + 1
    }
    return {
      maxConcurrent: this.#maxConcurrent, active: this.#activeTotal,
      availableConcurrent: this.#maxConcurrent - this.#activeTotal,
      maxPerProject: this.#maxPerProject, activeByProject,
      waiting: this.#waiters.length, waitingByProject,
    }
  }
}

/** FIFO mutex keyed by project/workspace. Cancellation removes an unscheduled waiter. */
export class WorkspaceWriteLocks {
  #locks = new Map()

  async acquire(key, { signal } = {}) {
    if (!nonEmpty(key)) throw new Error('A workspace lock key is required')
    if (signal?.aborted) throw signal.reason ?? abortError()
    let entry = this.#locks.get(key)
    if (!entry) {
      entry = { locked: false, queue: [] }
      this.#locks.set(key, entry)
    }
    if (!entry.locked) {
      entry.locked = true
      return this.#lease(key, entry)
    }
    return new Promise((resolve, reject) => {
      const waiter = { signal, resolve, reject, cleanup: () => {} }
      if (signal) {
        const onAbort = () => {
          const index = entry.queue.indexOf(waiter)
          if (index >= 0) entry.queue.splice(index, 1)
          waiter.cleanup()
          reject(signal.reason ?? abortError())
        }
        signal.addEventListener('abort', onAbort, { once: true })
        waiter.cleanup = () => signal.removeEventListener('abort', onAbort)
      }
      entry.queue.push(waiter)
    })
  }

  #lease(key, entry) {
    let released = false
    return {
      key,
      get released() { return released },
      release: () => {
        if (released) return false
        released = true
        this.#next(key, entry)
        return true
      },
    }
  }

  #next(key, entry) {
    while (entry.queue.length > 0) {
      const waiter = entry.queue.shift()
      waiter.cleanup()
      if (waiter.signal?.aborted) {
        waiter.reject(waiter.signal.reason ?? abortError())
        continue
      }
      waiter.resolve(this.#lease(key, entry))
      return
    }
    entry.locked = false
    this.#locks.delete(key)
  }

  snapshot() {
    const locked = []
    let waiting = 0
    for (const [key, entry] of [...this.#locks.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (entry.locked) locked.push(key)
      waiting += entry.queue.length
    }
    return { locked, waiting }
  }
}

export default ResourceScheduler
