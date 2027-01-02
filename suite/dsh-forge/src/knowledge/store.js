/**
 * Knowledge Core (FORGE 2.0 §7). Project-scoped, append-only knowledge items
 * with revisions, FTS, relationship traversal and optional vector retrieval.
 */

import { knowledge as validateKnowledge } from '../core/schema.js'

const text = (value) => typeof value === 'string' && value.trim() !== ''

export class KnowledgeBase {
  constructor(store) {
    this.store = store
  }

  append(project, input, meta = {}) {
    if (!text(project)) throw new Error('project is required')
    const checked = validateKnowledge({ ...input, project_id: project })
    if (!checked.ok) throw new Error(checked.errors.join('; '))
    const record = checked.value
    return this.store.transaction(() => {
      const db = this.store.db
      if (!db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      if (db.prepare('SELECT id FROM knowledge WHERE project_id=? AND id=?').get(project, record.id)) {
        throw new Error('Duplicate knowledge id')
      }
      if (text(record.supersedes)) {
        const previous = this.get(project, record.supersedes)
        if (previous.kind !== record.kind) throw new Error('Knowledge revision must keep the same kind')
        record.revision = (previous.revision ?? 1) + 1
      }
      db.prepare('INSERT INTO knowledge(project_id,id,record,created_at,updated_at) VALUES(?,?,?,?,?)')
        .run(project, record.id, JSON.stringify(record), Date.now(), Date.now())
      db.prepare('INSERT INTO knowledge_search(project_id,id,title,content) VALUES(?,?,?,?)')
        .run(project, record.id, record.title, record.content)
      this.store.event(project, 'knowledge.appended', {
        id: record.id, kind: record.kind, revision: record.revision,
        ...(record.supersedes ? { supersedes: record.supersedes } : {}),
      }, {
        ...(typeof meta.correlationId === 'string' ? { correlationId: meta.correlationId } : {}),
        ...(typeof meta.workflowId === 'string' ? { workflowId: meta.workflowId } : {}),
      })
      return this.get(project, record.id)
    })
  }

  get(project, id) {
    const row = this.store.db.prepare('SELECT record FROM knowledge WHERE project_id=? AND id=?').get(project, id)
    if (!row) throw new Error(`Unknown knowledge: ${id}`)
    return JSON.parse(row.record)
  }

  list(project, { kind, tag, limit = 1000 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000) throw new Error('Invalid knowledge limit')
    const rows = this.store.db.prepare('SELECT record FROM knowledge WHERE project_id=? ORDER BY rowid DESC LIMIT ?')
      .all(project, limit).map((row) => JSON.parse(row.record))
    return rows.filter((item) => {
      if (kind !== undefined && item.kind !== kind) return false
      if (tag !== undefined && !(item.tags ?? []).includes(tag)) return false
      return true
    })
  }

  revisions(project, id) {
    const chain = [this.get(project, id)]
    const seen = new Set([id])
    let current = chain[0]
    while (text(current.supersedes) && !seen.has(current.supersedes)) {
      seen.add(current.supersedes)
      current = this.get(project, current.supersedes)
      chain.push(current)
    }
    return chain.reverse()
  }

  /** Traverse knowledge relationships in both directions within a project. */
  related(project, id, { maxNodes = 100 } = {}) {
    if (!Number.isSafeInteger(maxNodes) || maxNodes < 1 || maxNodes > 1000) throw new Error('Invalid traversal')
    const queue = [id], seen = new Set(), entries = []
    const children = this.store.db.prepare(`SELECT DISTINCT k.id FROM knowledge k,
      json_each(k.record,'$.relationships') r WHERE k.project_id=? AND r.value=?`)
    while (queue.length && seen.size < maxNodes) {
      const next = queue.shift()
      if (seen.has(next)) continue
      seen.add(next)
      let entry
      try { entry = this.get(project, next) } catch { continue }
      entries.push(entry)
      queue.push(...entry.relationships, ...children.all(project, next).map((row) => row.id))
    }
    return entries
  }

  /** Ordered retrieval: exact, tags, full-text, relationship graph, optional vector provider. */
  async retrieve(project, query, { limit = 20, includeGraph = true, vectorProvider = null } = {}) {
    if (!text(query) || query.length > 512 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new Error('Invalid knowledge retrieval query')
    }
    if (vectorProvider !== null &&
        (typeof vectorProvider !== 'object' || typeof vectorProvider.search !== 'function')) {
      throw new Error('Invalid vector provider')
    }
    const db = this.store.db
    const items = [], seen = new Set()
    const add = (ids) => {
      const added = []
      for (const id of ids) {
        if (seen.has(id)) continue
        let entry
        try { entry = this.get(project, id) } catch { continue }
        seen.add(id)
        added.push(id)
        if (items.length < limit) items.push(entry)
      }
      return added
    }
    const exactIds = db.prepare(`SELECT id FROM knowledge WHERE project_id=? AND (
      id=? OR json_extract(record,'$.title')=? OR json_extract(record,'$.source_ref')=?
    ) ORDER BY rowid DESC`).all(project, query, query, query).map((row) => row.id)
    const exact = add(exactIds)
    const tagIds = db.prepare(`SELECT DISTINCT k.id FROM knowledge k,
      json_each(k.record,'$.tags') tag WHERE k.project_id=? AND lower(CAST(tag.value AS TEXT)) LIKE ?
      ORDER BY k.rowid DESC`).all(project, `%${query.toLowerCase()}%`).map((row) => row.id)
    const tags = add(tagIds)
    const tokens = query.match(/[\p{L}\p{N}_]+/gu) ?? []
    const ftsIds = tokens.length ? db.prepare(`SELECT id FROM knowledge_search
      WHERE knowledge_search MATCH ? AND project_id=? ORDER BY rank LIMIT 500`)
      .all(tokens.map((token) => '"' + token + '"').join(' AND '), project).map((row) => row.id) : []
    const fulltext = add(ftsIds)
    let graph = []
    if (includeGraph && (exact.length + tags.length + fulltext.length) > 0) {
      const relatedIds = []
      for (const seed of new Set([...exact, ...tags, ...fulltext]).values()) {
        for (const entry of this.related(project, seed, { maxNodes: limit })) {
          if (entry.id !== seed) relatedIds.push(entry.id)
        }
      }
      graph = add(relatedIds)
    }
    let vector = { available: false, ids: [], reason: 'vector provider not configured' }
    if (vectorProvider !== null) {
      try {
        const result = await vectorProvider.search({ project, query, limit })
        const ids = (Array.isArray(result) ? result : [])
          .map((item) => typeof item === 'string' ? item : item?.id).filter(text)
        vector = { available: true, ids: add(ids) }
      } catch (error) {
        vector = { available: true, ids: [], error: error instanceof Error ? error.message : String(error) }
      }
    }
    return {
      query, count: items.length, items,
      stages: {
        exact: { count: exact.length, ids: exact },
        tags: { count: tags.length, ids: tags },
        fulltext: { count: fulltext.length, ids: fulltext },
        graph: { count: graph.length, ids: graph },
        vector,
      },
    }
  }
}

export default KnowledgeBase
