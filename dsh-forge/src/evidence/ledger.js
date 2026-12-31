import { randomUUID } from 'node:crypto'
import { evidence } from '../core/schema.js'

export const VISIBILITIES = Object.freeze(['public-observation', 'user-requirement', 'internal-analysis', 'derived'])
const text = value => typeof value === 'string' && value.trim().length > 0

/** Append-only evidence records scoped to a project and a registered source artifact. */
export class EvidenceLedger {
  constructor(store) { this.store = store }

  #trustLevel(project, entry) {
    const rows = this.store.db.prepare('SELECT verifier,result FROM evidence_verifications WHERE project_id=? AND evidence_id=?')
      .all(project, entry.evidence.id)
    const producer = entry.evidence.source?.product
    const verdicts = rows.map((row) => {
      try { return { ...row, result: JSON.parse(row.result).verdict } }
      catch { return row }
    })
    if (verdicts.some((row) => row.result === 'rejected')) return 'untrusted'
    if (verdicts.some((row) => row.result === 'confirmed' && row.verifier !== producer)) return 'validated'
    return ['OBSERVED', 'DERIVED'].includes(entry.evidence.status) ? 'observed' : 'untrusted'
  }

  get(project, id) {
    const row = this.store.db.prepare('SELECT record,artifact_hash FROM evidence WHERE project_id=? AND id=?').get(project, id)
    if (!row) throw new Error(`Unknown evidence: ${id}`)
    const entry = { ...JSON.parse(row.record), artifactHash: row.artifact_hash }
    return { ...entry, trustLevel: this.#trustLevel(project, entry) }
  }

  list(project, { status, visibility, taskId, limit = 1000 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) throw new Error('Invalid evidence limit')
    if (status !== undefined && !['OBSERVED', 'DERIVED', 'INFERRED', 'UNKNOWN'].includes(status)) throw new Error('Invalid evidence status')
    if (visibility !== undefined && !VISIBILITIES.includes(visibility)) throw new Error('Invalid evidence visibility')
    const rows = this.store.db.prepare('SELECT id FROM evidence WHERE project_id=? ORDER BY rowid DESC LIMIT ?').all(project, limit)
    return rows.map((row) => this.get(project, row.id)).filter((entry) => {
      if (status !== undefined && entry.evidence.status !== status) return false
      if (visibility !== undefined && entry.visibility !== visibility) return false
      if (taskId !== undefined && !(entry.evidence.related_task_ids ?? []).includes(taskId)) return false
      return true
    })
  }

  /** Follow supersedes links backwards and return the revision history in order. */
  revisions(project, id) {
    const chain = [this.get(project, id)]
    const seen = new Set([id])
    let current = chain[0]
    while (typeof current.evidence.supersedes === 'string' && !seen.has(current.evidence.supersedes)) {
      seen.add(current.evidence.supersedes)
      current = this.get(project, current.evidence.supersedes)
      chain.push(current)
    }
    return chain.reverse()
  }

  latest(project, id) {
    let current = id
    const seen = new Set()
    while (!seen.has(current)) {
      seen.add(current)
      const next = this.store.db.prepare(`SELECT id FROM evidence WHERE project_id=?
        AND json_extract(record,'$.evidence.supersedes')=? ORDER BY rowid DESC LIMIT 1`).get(project, current)
      if (!next) break
      current = next.id
    }
    return this.get(project, current)
  }

  snapshot(project) {
    const entries = this.list(project, { limit: 5000 })
    const superseded = new Set(entries.map((entry) => entry.evidence.supersedes).filter(Boolean))
    return Object.fromEntries(entries.filter((entry) => !superseded.has(entry.evidence.id)).map((entry) => [entry.evidence.id, {
      revision: entry.evidence.revision ?? 1,
      artifactHash: entry.artifactHash,
      status: entry.evidence.status,
      trustLevel: entry.trustLevel,
    }]))
  }

  /** Search exact IDs and source hashes first, then full-text claims. */
  search(project, query, { limit = 20, visibility = VISIBILITIES } = {}) {
    if (!text(query) || query.length > 512 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        !Array.isArray(visibility) || visibility.some(v => !VISIBILITIES.includes(v))) throw new Error('Invalid search')
    const db = this.store.db
    const exact = db.prepare('SELECT id FROM evidence WHERE project_id=? AND (id=? OR artifact_hash=?)')
      .all(project, query, query)
    const tokens = query.match(/[\p{L}\p{N}_]+/gu) ?? []
    const matches = tokens.length ? db.prepare(`SELECT id FROM evidence_search
      WHERE evidence_search MATCH ? AND project_id=? ORDER BY rank LIMIT 500`)
      .all(tokens.map(t => '"' + t + '"').join(' AND '), project) : []
    const ids = [...new Set([...exact, ...matches].map(row => row.id))]
    return ids.map(id => this.get(project, id)).filter(entry => visibility.includes(entry.visibility)).slice(0, limit)
  }

  /** Traverse evidence relationships in both directions within a project. */
  related(project, id, { maxNodes = 100, visibility = VISIBILITIES } = {}) {
    if (!Number.isSafeInteger(maxNodes) || maxNodes < 1 || maxNodes > 1000 ||
        !Array.isArray(visibility) || visibility.some(v => !VISIBILITIES.includes(v))) throw new Error('Invalid traversal')
    const queue = [id], seen = new Set(), entries = []
    const children = this.store.db.prepare(`SELECT DISTINCT e.id FROM evidence e,
      json_each(e.record,'$.evidence.related_evidence') r WHERE e.project_id=? AND r.value=?`)
    while (queue.length && seen.size < maxNodes) {
      const next = queue.shift()
      if (seen.has(next)) continue
      seen.add(next)
      const entry = this.get(project, next)
      if (!visibility.includes(entry.visibility)) continue
      entries.push(entry)
      queue.push(...entry.evidence.related_evidence, ...children.all(project, next).map(row => row.id))
    }
    return entries
  }

  append(project, input, { visibility, artifactHash, correlationId, workflowId }) {
    const checked = evidence(input)
    if (!checked.ok) throw new Error(checked.errors.join('; '))
    const record = checked.value
    if (record.project_id !== project) throw new Error('Evidence project mismatch')
    if (!VISIBILITIES.includes(visibility)) throw new Error('Invalid evidence visibility')
    if (visibility === 'derived' && record.status !== 'DERIVED') throw new Error('Derived visibility requires DERIVED status')
    if (record.status === 'DERIVED' && (!record.related_evidence.length || visibility !== 'derived')) {
      throw new Error('Derived evidence requires dependencies and derived visibility')
    }
    if (typeof artifactHash !== 'string' || !/^[a-f0-9]{64}$/.test(artifactHash)) throw new Error('Source artifact hash required')
    return this.store.transaction(() => {
      const db = this.store.db
      if (!db.prepare('SELECT hash FROM artifacts WHERE project_id=? AND hash=?').get(project, artifactHash)) {
        throw new Error('Source artifact not found in project')
      }
      if (db.prepare('SELECT id FROM evidence WHERE project_id=? AND id=?').get(project, record.id)) throw new Error('Duplicate evidence id')
      for (const id of record.related_evidence) this.get(project, id)
      if (typeof record.supersedes === 'string') {
        const previous = this.get(project, record.supersedes)
        const previousKind = previous.evidence.evidence_type ?? previous.evidence.kind
        const nextKind = record.evidence_type ?? record.kind
        if (previousKind !== nextKind) throw new Error('Evidence revision must keep the same evidence type')
        record.revision = (previous.evidence.revision ?? 1) + 1
      } else if (record.revision === undefined) {
        record.revision = 1
      }
      db.prepare('INSERT INTO evidence(project_id,id,record,artifact_hash) VALUES(?,?,?,?)')
        .run(project, record.id, JSON.stringify({ evidence: record, visibility }), artifactHash)
      this.store.event(project, 'evidence.appended', { id: record.id, visibility, artifactHash }, {
        ...(typeof correlationId === 'string' ? { correlationId } : {}),
        ...(typeof workflowId === 'string' ? { workflowId } : {}),
      })
      return this.get(project, record.id)
    })
  }

  /** Store an independent verification reference without rewriting the original claim. */
  verify(project, evidenceId, supportingId, verifier, result, meta = {}) {
    if (!text(verifier) || !['confirmed', 'rejected'].includes(result)) throw new Error('Invalid verification')
    if (evidenceId === supportingId) throw new Error('Verification requires distinct evidence')
    return this.store.transaction(() => {
      this.get(project, evidenceId)
      if (this.get(project, evidenceId).evidence.source?.product === verifier) {
        throw new Error('Verification must be independent of the evidence producer')
      }
      const support = this.get(project, supportingId)
      if (!['OBSERVED', 'DERIVED'].includes(support.evidence.status)) throw new Error('Verification requires observed or derived support')
      const seen = new Set()
      const checkIndependent = id => {
        if (id === evidenceId) throw new Error('Verification support depends on the claim')
        if (seen.has(id)) return
        seen.add(id)
        const entry = this.get(project, id)
        for (const parent of entry.evidence.related_evidence) checkIndependent(parent)
      }
      checkIndependent(supportingId)
      const id = randomUUID()
      this.store.db.prepare('INSERT INTO evidence_verifications(project_id,id,evidence_id,verifier,result,created_at) VALUES(?,?,?,?,?,?)')
        .run(project, id, evidenceId, verifier, JSON.stringify({ verdict: result, supportingId }), Date.now())
      this.store.event(project, 'evidence.verified', { id, evidenceId, supportingId, verifier, result }, {
        ...(typeof meta.correlationId === 'string' ? { correlationId: meta.correlationId } : {}),
        ...(typeof meta.workflowId === 'string' ? { workflowId: meta.workflowId } : {}),
      })
      return id
    })
  }
}
