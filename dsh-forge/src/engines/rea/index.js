import { triageFile, compareTriage } from './triage.js'
export { triageFile, compareTriage }
export { inspectLicenses, inspectHar } from './inventory.js'

/** External analysis providers are opt-in. The host owns authorization and isolation. */
export class AnalysisProviders {
  #providers = new Map()
  register(provider) {
    if (!provider || typeof provider.id !== 'string' || !provider.id ||
        this.#providers.has(provider.id) || !Array.isArray(provider.capabilities) ||
        typeof provider.analyze !== 'function') throw new Error('Invalid analysis provider')
    this.#providers.set(provider.id, provider)
  }
  describe() {
    return [...this.#providers.values()].map(p => ({ id: p.id, capabilities: [...p.capabilities] }))
  }
  async analyze(id, capability, input, authorize, options = {}) {
    const provider = this.#providers.get(id)
    if (!provider || !provider.capabilities.includes(capability)) throw new Error('Unsupported analysis capability')
    if (typeof authorize !== 'function' || await authorize({ id, capability, input }) !== true) {
      throw new Error('Analysis authorization required')
    }
    return provider.analyze(capability, input, options)
  }
}

/** Persist a local triage result as internal analysis evidence. */
export async function recordTriage({ store, ledger, project, path }) {
  const result = await triageFile(path)
  const artifactHash = store.putArtifact(project, JSON.stringify(result), 'application/json')
  const id = 'ev-triage-' + result.sha256 + '-' + result.format.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  try { return { result, record: ledger.get(project, id) } }
  catch (error) {
    if (!String(error.message).startsWith('Unknown evidence:')) throw error
  }
  const record = ledger.append(project, {
    schema_version: '1.0', id, project_id: project, status: 'OBSERVED',
    claim: 'Local file identified as ' + result.format + ' with SHA-256 ' + result.sha256,
    source: { product: 'forge-rea', adapter: 'local-triage' },
    timestamp: new Date().toISOString(), raw_reference: 'sha256:' + artifactHash,
    limitations: result.limitations,
  }, { visibility: 'internal-analysis', artifactHash })
  return { result, record }
}
