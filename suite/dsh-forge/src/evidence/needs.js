import { createHash } from 'node:crypto'

const TRUST_RANK = Object.freeze({ untrusted: 0, observed: 1, validated: 2 })
const text = (value) => typeof value === 'string' && value.trim() !== ''

/** Validate an optional immutable specification reference stored in a plan binding. */
export function normalizeSpecRef(input) {
  if (input === undefined || input === null) return null
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('specRef must be an object')
  const spec = {}
  if (input.sha256 !== undefined) {
    if (typeof input.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(input.sha256)) {
      throw new Error('specRef.sha256 must be 64 lowercase hex characters')
    }
    spec.sha256 = input.sha256
  }
  if (input.revision !== undefined) {
    if (!Number.isSafeInteger(input.revision) || input.revision < 1) {
      throw new Error('specRef.revision must be a positive integer')
    }
    spec.revision = input.revision
  }
  if (input.uri !== undefined) {
    if (!text(input.uri)) throw new Error('specRef.uri must be a non-empty string')
    spec.uri = input.uri.trim()
  }
  if (Object.keys(spec).length === 0) throw new Error('specRef must include sha256, revision or uri')
  return spec
}

/** Validate and normalize evidence requirements carried by a plan. */
export function normalizeNeeds(needs) {
  if (needs === undefined) return []
  if (!Array.isArray(needs)) throw new Error('requiredEvidence must be an array')
  return needs.map((need, index) => {
    if (need === null || typeof need !== 'object' || Array.isArray(need) || !text(need.kind)) {
      throw new Error(`requiredEvidence[${index}].kind must be a non-empty string`)
    }
    const scope = need.scope ?? []
    if (!Array.isArray(scope) || scope.some((item) => !text(item))) {
      throw new Error(`requiredEvidence[${index}].scope must be an array of non-empty strings`)
    }
    const minTrust = need.minTrust ?? 'observed'
    if (!['observed', 'validated'].includes(minTrust)) {
      throw new Error(`requiredEvidence[${index}].minTrust must be observed or validated`)
    }
    return { kind: need.kind.trim(), scope: scope.map((item) => item.trim()), minTrust }
  })
}

/**
 * Assess whether the ledger currently satisfies every required evidence kind.
 * Only observed/validated evidence counts; INFERRED/UNKNOWN and expired records do not.
 */
export function assessNeeds({ ledger, project, needs, now = Date.now() }) {
  if (!ledger || typeof ledger.list !== 'function') throw new Error('A ledger is required')
  const required = normalizeNeeds(needs)
  const entries = ledger.list(project, { limit: 5000 })
  const satisfied = []
  const missing = []
  for (const need of required) {
    const matching = entries.filter((entry) => {
      const kind = entry.evidence.evidence_type ?? entry.evidence.kind
      if (kind !== need.kind) return false
      if (need.scope.length > 0) {
        if (!Array.isArray(entry.evidence.scope) || !need.scope.every((scope) => entry.evidence.scope.includes(scope))) {
          return false
        }
      }
      if (entry.evidence.expires_at !== undefined) {
        const expires = Date.parse(entry.evidence.expires_at)
        if (!Number.isFinite(expires) || expires <= now) return false
      }
      return (TRUST_RANK[entry.trustLevel] ?? 0) >= TRUST_RANK[need.minTrust]
    })
    if (matching.length > 0) {
      satisfied.push({ kind: need.kind, scope: need.scope, evidenceIds: matching.map((entry) => entry.evidence.id) })
    } else {
      missing.push({
        kind: need.kind,
        scope: need.scope,
        minTrust: need.minTrust,
        reason: `No ${need.minTrust} evidence of kind "${need.kind}"${need.scope.length ? ` in scope ${need.scope.join(', ')}` : ''}`,
      })
    }
  }
  return { ok: missing.length === 0, satisfied, missing }
}

/** Create a deterministic binding of input evidence revisions and optional spec reference. */
export function createEvidenceBinding({ project, planId, ledger, specRef = null }) {
  if (!text(project) || !text(planId)) throw new Error('project and planId are required')
  if (!ledger || typeof ledger.snapshot !== 'function') throw new Error('A ledger is required')
  const evidence = ledger.snapshot(project)
  const payload = { schema_version: '1.0', planId, specRef, evidence }
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex')
  return { ...payload, digest }
}

/**
 * Conservative drift check: only changes to bound evidence or spec make the
 * binding stale. New unrelated evidence is reported but does not auto-stale.
 */
export function assessDrift({ binding, ledger, project, now = Date.now() }) {
  if (!binding || typeof binding !== 'object') throw new Error('A binding is required')
  const snapshot = ledger.snapshot(project)
  const changed = [], missing = [], expired = [], unrelatedNew = []
  for (const [id, bound] of Object.entries(binding.evidence ?? {})) {
    let latest
    try { latest = ledger.latest(project, id) } catch { missing.push(id); continue }
    const latestRevision = latest.evidence.revision ?? 1
    if (latestRevision !== bound.revision || latest.artifactHash !== bound.artifactHash) {
      changed.push({ id, from: bound, to: { revision: latestRevision, artifactHash: latest.artifactHash } })
    }
    if (latest.evidence.expires_at !== undefined) {
      const expires = Date.parse(latest.evidence.expires_at)
      if (!Number.isFinite(expires) || expires <= now) expired.push(id)
    }
  }
  for (const id of Object.keys(snapshot)) {
    if (!Object.hasOwn(binding.evidence ?? {}, id)) unrelatedNew.push(id)
  }
  return {
    stale: changed.length > 0 || missing.length > 0 || expired.length > 0,
    changed, missing, expired, unrelatedNew,
  }
}
