/**
 * REA Engine capability matrix (FORGE 2.0 §4).
 *
 * Every capability domain has an explicit route: either a bounded local
 * implementation, or a registered external provider (Ghidra/JADX/Frida/REA
 * MCP bridge) with authorization, health, timeout and cancellation. Missing
 * providers fail closed; local coverage is never presented as full REA parity.
 */

import { triageFile, compareTriage } from './triage.js'
import { inspectLicenses, inspectHar } from './inventory.js'
import { withTimeout } from '../../security/limits.js'

export const REA_CAPABILITY_MATRIX = Object.freeze([
  { id: 'triage', name: 'Triage', local: true },
  { id: 'static-analysis', name: 'Static Analysis', local: true },
  { id: 'function-analysis', name: 'Function Analysis', local: false },
  { id: 'reference-analysis', name: 'Reference Analysis', local: false },
  { id: 'call-graph', name: 'Call Graph', local: false },
  { id: 'deep-coverage', name: 'Deep Coverage', local: false },
  { id: 'feature-trace', name: 'Feature Trace', local: false },
  { id: 'version-compare', name: 'Version Compare', local: true },
  { id: 'runtime-analysis', name: 'Runtime Analysis', local: false },
  { id: 'protocol-analysis', name: 'Protocol Analysis', local: true },
  { id: 'license-analysis', name: 'License Analysis', local: true },
  { id: 'evidence-report', name: 'Evidence & Report', local: true },
])

const LOCAL = new Set(REA_CAPABILITY_MATRIX.filter((entry) => entry.local).map((entry) => entry.id))
const ALL = new Set(REA_CAPABILITY_MATRIX.map((entry) => entry.id))
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''

function jsonInput(value) {
  if (typeof value === 'string' || Buffer.isBuffer(value)) return value
  if (value !== null && typeof value === 'object') return JSON.stringify(value)
  throw new Error('JSON document is required')
}

function localHandlers() {
  return {
    triage: async (input) => triageFile(input.path),
    'static-analysis': async (input) => {
      const result = await triageFile(input.path)
      return {
        format: result.format, bits: result.bits, architecture: result.structure?.architecture ?? null,
        sha256: result.sha256, size: result.size, strings: result.strings,
        sections: result.structure?.sections ?? [], symbols: result.structure?.symbols ?? [],
        imports: result.structure?.imports ?? [], archive: result.archive ?? null,
        coverage: result.coverage, limitations: result.limitations,
        complete: result.structure?.complete !== false && result.archive?.complete !== false,
      }
    },
    'version-compare': async (input) => {
      if (!input?.before || !input?.after) throw new Error('before and after triage results are required')
      return compareTriage(input.before, input.after)
    },
    'license-analysis': async (input) => inspectLicenses(jsonInput(input?.json ?? input?.document ?? input)),
    'protocol-analysis': async (input) => inspectHar(jsonInput(input?.har ?? input?.json ?? input)),
    'evidence-report': async (input) => {
      const entries = Array.isArray(input?.evidence) ? input.evidence : []
      const byStatus = {}, byTrust = {}
      for (const entry of entries) {
        const status = entry?.evidence?.status ?? entry?.status ?? 'UNKNOWN'
        const trust = entry?.trustLevel ?? entry?.trust_level ?? 'unknown'
        byStatus[status] = (byStatus[status] ?? 0) + 1
        byTrust[trust] = (byTrust[trust] ?? 0) + 1
      }
      return {
        total: entries.length, byStatus, byTrust,
        limitations: ['Summary only; does not independently verify evidence'],
        complete: true,
      }
    },
  }
}

export class ReaEngine {
  constructor({ providers = null, defaultTimeoutMs = 60000 } = {}) {
    if (!Number.isSafeInteger(defaultTimeoutMs) || defaultTimeoutMs < 1) throw new Error('Invalid default timeout')
    this.providers = providers
    this.defaultTimeoutMs = defaultTimeoutMs
    this.local = localHandlers()
  }

  /** Capability matrix with local/provider routes and current availability. */
  capabilities() {
    const provided = new Map()
    for (const descriptor of this.providers?.describe?.() ?? []) {
      for (const capability of descriptor.capabilities ?? []) {
        if (!provided.has(capability)) provided.set(capability, [])
        provided.get(capability).push(descriptor.id)
      }
    }
    return REA_CAPABILITY_MATRIX.map((entry) => ({
      id: entry.id, name: entry.name, local: entry.local,
      provider_required: !entry.local,
      providers: provided.get(entry.id) ?? [],
      available: entry.local || (provided.get(entry.id)?.length ?? 0) > 0,
    }))
  }

  /**
   * Capability matrix plus live provider health for the calling DSH context.
   * Providers that cannot see their mapped tools in this Agent scope are
   * reported unavailable instead of being advertised as ready.
   */
  async capabilitiesWithHealth(context = null) {
    const matrix = this.capabilities()
    if (!this.providers || typeof this.providers.healthCheck !== 'function') return matrix
    const descriptors = typeof this.providers.describe === 'function' ? this.providers.describe() : []
    const health = new Map()
    for (const descriptor of descriptors) {
      try { health.set(descriptor.id, await this.providers.healthCheck(descriptor.id, { context })) }
      catch (error) {
        health.set(descriptor.id, {
          available: false,
          reason: error instanceof Error ? error.message : String(error),
        })
      }
    }
    return matrix.map((entry) => {
      const providerHealth = entry.providers.map((id) => {
        const verdict = health.get(id)
        const detail = Array.isArray(verdict?.details)
          ? verdict.details.find((item) => item?.capability === entry.id)
          : null
        return {
          id,
          available: detail !== null && detail !== undefined
            ? detail.available === true
            : verdict?.available === true,
          ...(Array.isArray(detail?.tools) ? { tools: detail.tools } : {}),
          ...(detail === null || detail === undefined
            ? (verdict?.reason ? { reason: verdict.reason } : {}) : {}),
        }
      })
      return {
        ...entry,
        provider_health: providerHealth,
        available: entry.local || providerHealth.some((item) => item.available === true),
      }
    })
  }

  async analyze(capability, input, {
    authorize, signal, timeoutMs = this.defaultTimeoutMs, providerId, context = null,
  } = {}) {
    if (!ALL.has(capability)) throw new Error(`Unknown REA capability: ${String(capability)}`)
    if (typeof authorize !== 'function') throw new Error('REA analysis authorization required')
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) throw new Error('Invalid REA timeout')
    if (signal?.aborted) throw new Error('REA analysis aborted')
    if (await authorize({ capability, input }) !== true) {
      const error = new Error('REA analysis authorization required')
      error.code = 'REA_AUTHORIZATION_REQUIRED'
      throw error
    }

    const useLocal = providerId === undefined && LOCAL.has(capability)
    if (useLocal) {
      const result = await withTimeout((timeoutSignal) => {
        const activeSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
        const invoked = this.local[capability](input, { signal: activeSignal })
        return Promise.race([
          invoked,
          new Promise((_, reject) => activeSignal.addEventListener('abort',
            () => reject(new Error('REA analysis aborted')), { once: true })),
        ])
      }, { timeoutMs, label: `REA ${capability}` })
      const complete = typeof result?.complete === 'boolean'
        ? result.complete
        : capability === 'triage'
          ? (result?.structure?.complete !== false && result?.archive?.complete !== false)
          : true
      return {
        capability, source: 'local', providerId: null, result, complete,
        limitations: Array.isArray(result?.limitations) ? result.limitations : [],
      }
    }

    const provider = this.providers
    if (!provider || typeof provider.analyze !== 'function') {
      const error = new Error(`No registered provider supports capability: ${capability}`)
      error.code = 'REA_PROVIDER_REQUIRED'
      throw error
    }
    const candidates = (provider.describe?.() ?? []).filter((item) => item.capabilities.includes(capability))
    if (candidates.length === 0) {
      const error = new Error(`No registered provider supports capability: ${capability}`)
      error.code = 'REA_PROVIDER_REQUIRED'
      throw error
    }
    if (providerId !== undefined && !candidates.some((item) => item.id === providerId)) {
      throw new Error(`Provider ${providerId} does not support capability: ${capability}`)
    }
    const selected = providerId ?? candidates[0].id
    if (typeof provider.healthCheck === 'function') {
      const health = await provider.healthCheck(selected, { context })
      const capabilityHealth = Array.isArray(health?.details)
        ? health.details.find((item) => item?.capability === capability)
        : null
      const available = capabilityHealth !== null && capabilityHealth !== undefined
        ? capabilityHealth.available === true
        : health?.available === true
      if (!available) {
        const error = new Error(`REA provider unavailable: ${health?.reason ?? selected}`)
        error.code = 'REA_PROVIDER_UNAVAILABLE'
        throw error
      }
    }
    const result = await withTimeout((timeoutSignal) => {
      const activeSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
      return provider.analyze(selected, capability, input, async () => true, {
        signal: activeSignal, timeoutMs, context,
      })
    }, { timeoutMs, label: `REA ${capability}` })
    return {
      capability, source: 'provider', providerId: selected, result,
      complete: typeof result?.complete === 'boolean' ? result.complete : false,
      limitations: Array.isArray(result?.limitations)
        ? result.limitations
        : ['Provider result; completeness depends on the provider'],
    }
  }
}

export default ReaEngine
