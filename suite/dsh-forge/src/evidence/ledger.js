import { randomUUID } from 'node:crypto'
import { evidence } from '../core/schema.js'
import { canonicalEvidence } from './model.js'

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

  /** Canonical Evidence 2.0 projection of one ledger entry. */
  canonical(project, id) {
    return canonicalEvidence(this.get(project, id))
  }

  /** Canonical Evidence 2.0 projections using the same filters as list(). */
  listCanonical(project, options = {}) {
    return this.list(project, options).map(canonicalEvidence)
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

  /**
   * Ordered retrieval (FORGE 2.0 §7): exact identity/source fields, tags/keywords,
   * full-text claim search, relationship graph and an optional vector provider.
   * Missing vector provider degrades explicitly; it is never a runtime dependency.
   */
  async retrieve(project, query, {
    limit = 20, visibility = VISIBILITIES, includeGraph = true, vectorProvider = null,
  } = {}) {
    if (!text(query) || query.length > 512 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
        !Array.isArray(visibility) || visibility.some(v => !VISIBILITIES.includes(v))) {
      throw new Error('Invalid retrieval query')
    }
    if (vectorProvider !== null &&
        (typeof vectorProvider !== 'object' || typeof vectorProvider.search !== 'function')) {
      throw new Error('Invalid vector provider')
    }
    const db = this.store.db
    const items = []
    const seen = new Set()
    const add = (ids) => {
      const added = []
      for (const id of ids) {
        if (seen.has(id)) continue
        let entry
        try { entry = this.get(project, id) } catch { continue }
        if (!visibility.includes(entry.visibility)) continue
        seen.add(id)
        added.push(id)
        if (items.length < limit) items.push(entry)
      }
      return added
    }

    const exactIds = db.prepare(`SELECT id FROM evidence WHERE project_id=? AND (
      id=? OR artifact_hash=? OR json_extract(record,'$.evidence.location.path')=?
      OR json_extract(record,'$.evidence.source_ref')=? OR json_extract(record,'$.evidence.symbol')=?
      OR json_extract(record,'$.evidence.source_artifact_id')=?
      OR json_extract(record,'$.evidence.content_hash')=? OR json_extract(record,'$.evidence.source_hash')=?
    ) ORDER BY rowid DESC`).all(
      project, query, query, query, query, query, query, query, query,
    ).map((row) => row.id)
    const exact = add(exactIds)

    const tagIds = db.prepare(`SELECT DISTINCT e.id FROM evidence e,
      json_each(e.record,'$.evidence.scope') scope
      WHERE e.project_id=? AND lower(CAST(scope.value AS TEXT)) LIKE ?
      ORDER BY e.rowid DESC`).all(project, `%${query.toLowerCase()}%`).map((row) => row.id)
    const tags = add(tagIds)

    const tokens = query.match(/[\p{L}\p{N}_]+/gu) ?? []
    const ftsIds = tokens.length ? db.prepare(`SELECT id FROM evidence_search
      WHERE evidence_search MATCH ? AND project_id=? ORDER BY rank LIMIT 500`)
      .all(tokens.map((token) => '"' + token + '"').join(' AND '), project)
      .map((row) => row.id) : []
    const fulltext = add(ftsIds)

    let graph = []
    if (includeGraph && (exact.length + tags.length + fulltext.length) > 0) {
      const relatedIds = []
      for (const seed of new Set([...exact, ...tags, ...fulltext]).values()) {
        for (const entry of this.related(project, seed, { maxNodes: limit, visibility })) {
          if (entry.evidence.id !== seed) relatedIds.push(entry.evidence.id)
        }
      }
      graph = add(relatedIds)
    }

    let vector = { available: false, ids: [], reason: 'vector provider not configured' }
    if (vectorProvider !== null) {
      try {
        const result = await vectorProvider.search({ project, query, limit, visibility })
        const ids = (Array.isArray(result) ? result : []).map((item) =>
          typeof item === 'string' ? item : item?.evidence?.id ?? item?.id).filter(text)
        vector = { available: true, ids: add(ids) }
      } catch (error) {
        vector = {
          available: true, ids: [], error: error instanceof Error ? error.message : String(error),
        }
      }
    }
    return {
      query,
      count: items.length,
      items,
      stages: {
        exact: { count: exact.length, ids: exact },
        tags: { count: tags.length, ids: tags },
        fulltext: { count: fulltext.length, ids: fulltext },
        graph: { count: graph.length, ids: graph },
        vector,
      },
    }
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
