import { randomUUID } from 'node:crypto'
import { validateJsonSchema } from './schema-validate.js'

const schemaObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function validateInputWith(op, value) {
  if (op.validateInput) {
    if (op.validateInput(value) !== true) return false
  }
  if (op.inputSchema !== undefined && !validateJsonSchema(op.inputSchema, value).ok) return false
  return true
}

function validateOutputWith(op, value) {
  if (op.validateOutput) {
    if (op.validateOutput(value) !== true) return false
  }
  if (op.outputSchema !== undefined && !validateJsonSchema(op.outputSchema, value).ok) return false
  return true
}

function jsonSnapshot(value, maxBytes) {
  const text = JSON.stringify(value)
  if (typeof text !== 'string' || Buffer.byteLength(text) > maxBytes) throw new Error('Invalid or oversized tool data')
  return JSON.parse(text)
}

async function checkHealth(provider) {
  const controller = new AbortController()
  let timer
  try {
    const timeout = new Promise(resolve => {
      timer = setTimeout(() => { controller.abort(); resolve(false) }, 5000)
    })
    return await Promise.race([Promise.resolve().then(() => provider.healthCheck({ signal: controller.signal })), timeout]) === true
  } catch { return false } finally { clearTimeout(timer) }
}

/** Registry for host-provided, versioned tool adapters. */
export class ToolExecutor {
  #providers = new Map()
  #authorize
  #audit

  constructor({ authorize, audit }) {
    if (typeof authorize !== 'function' || typeof audit !== 'function') throw new Error('Authorization and audit are required')
    this.#authorize = authorize
    this.#audit = audit
  }

  register({ id, version, healthCheck, operations, concurrency = 1 }) {
    if (!/^[a-z][a-z0-9-]*$/.test(id ?? '') || this.#providers.has(id) ||
        typeof version !== 'string' || !version.trim() || typeof healthCheck !== 'function' ||
        !operations || !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 32) {
      throw new Error('Invalid tool adapter')
    }
    const entries = new Map()
    for (const [name, op] of Object.entries(operations)) {
      if (!/^[a-z][a-z0-9-]*$/.test(name) || typeof op?.execute !== 'function' ||
          (op.inputSchema !== undefined && !schemaObject(op.inputSchema)) ||
          (op.outputSchema !== undefined && !schemaObject(op.outputSchema)) ||
          (op.validateInput !== undefined && typeof op.validateInput !== 'function') ||
          (op.validateOutput !== undefined && typeof op.validateOutput !== 'function') ||
          (typeof op.validateInput !== 'function' && op.inputSchema === undefined) ||
          (typeof op.validateOutput !== 'function' && op.outputSchema === undefined)) {
        throw new Error('Invalid operation')
      }
      entries.set(name, { ...op })
    }
    if (!entries.size) throw new Error('Adapter operations required')
    this.#providers.set(id, { id, version, healthCheck, entries, concurrency, running: 0 })
  }

  unregister(id) {
    const provider = this.#providers.get(id)
    if (!provider || provider.running) throw new Error('Unknown or active adapter')
    this.#providers.delete(id)
  }

  async describe(id) {
    const provider = this.#providers.get(id)
    if (!provider) throw new Error('Unknown adapter')
    const healthy = await checkHealth(provider)
    return { id, version: provider.version, capabilities: [...provider.entries.keys()], healthy, running: provider.running }
  }

  async execute({ id, operation, input, scope, signal, timeoutMs = 60000 }) {
    const provider = this.#providers.get(id), op = provider?.entries.get(operation)
    if (!op || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) throw new Error('Invalid tool request')
    const snapshot = jsonSnapshot(input, 1024 * 1024)
    if (signal?.aborted || await validateInputWith(op, snapshot) !== true ||
        await this.#authorize({ id, operation, input: snapshot, scope }) !== true ||
        this.#providers.get(id) !== provider) throw new Error('Tool request denied')
    if (!await checkHealth(provider) || this.#providers.get(id) !== provider) throw new Error('Adapter unavailable')
    if (provider.running >= provider.concurrency) throw new Error('Adapter concurrency limit reached')
    const runId = randomUUID(), timeout = AbortSignal.timeout(timeoutMs)
    const active = signal ? AbortSignal.any([signal, timeout]) : timeout
    if (active.aborted) throw new Error('Tool request aborted')
    provider.running++
    let started = false, abort
    try {
      await this.#audit({ runId, id, operation, event: 'start' })
      if (active.aborted) throw new Error('Tool request aborted')
      const aborted = new Promise((_, reject) => {
        abort = () => reject(new Error('Tool request aborted or timed out'))
        active.addEventListener('abort', abort, { once: true })
      })
      started = true
      const work = Promise.resolve().then(() => op.execute(snapshot, { scope, signal: active }))
        .finally(() => { provider.running-- })
      const output = jsonSnapshot(await Promise.race([work, aborted]), 8 * 1024 * 1024)
      if (await validateOutputWith(op, output) !== true) throw new Error('Invalid tool output')
      await this.#audit({ runId, id, operation, event: 'succeeded' })
      return output
    } catch (error) {
      await this.#audit({ runId, id, operation, event: 'failed' })
      throw error
    } finally {
      if (abort) active.removeEventListener('abort', abort)
      if (!started) provider.running--
    }
  }
}
