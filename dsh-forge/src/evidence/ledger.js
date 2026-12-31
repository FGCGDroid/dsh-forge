import { randomUUID } from 'node:crypto'
import { evidence } from '../core/schema.js'

export const VISIBILITIES = Object.freeze(['public-observation', 'user-requirement', 'internal-analysis', 'derived'])
const text = value => typeof value === 'string' && value.trim().length > 0

/** Append-only evidence records scoped to a project and a registered source artifact. */
export class EvidenceLedger {
  constructor(store) { this.store = store }

  get(project, id) {
    const row = this.store.db.prepare('SELECT record,artifact_hash FROM evidence WHERE project_id=? AND id=?').get(project, id)
    if (!row) throw new Error(`Unknown evidence: ${id}`)
    return { ...JSON.parse(row.record), artifactHash: row.artifact_hash }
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

  append(project, input, { visibility, artifactHash }) {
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
      db.prepare('INSERT INTO evidence(project_id,id,record,artifact_hash) VALUES(?,?,?,?)')
        .run(project, record.id, JSON.stringify({ evidence: record, visibility }), artifactHash)
      this.store.event(project, 'evidence.appended', { id: record.id, visibility, artifactHash })
      return this.get(project, record.id)
    })
  }

  /** Store an independent verification reference without rewriting the original claim. */
  verify(project, evidenceId, supportingId, verifier, result) {
    if (!text(verifier) || !['confirmed', 'rejected'].includes(result)) throw new Error('Invalid verification')
    if (evidenceId === supportingId) throw new Error('Verification requires distinct evidence')
    return this.store.transaction(() => {
      this.get(project, evidenceId)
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
      this.store.event(project, 'evidence.verified', { id, evidenceId, supportingId, verifier, result })
      return id
    })
  }
}
