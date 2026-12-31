import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
import { createTaskState, transition } from './task.js'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const FAILURE_STATES = new Set(['failed', 'timed_out', 'cancelled', 'rejected', 'blocked', 'needs_replan'])
const requireText = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} must be a nonempty string`)
  return value
}
const move = (state, to, options = {}) => {
  const result = transition(state, { to, at: new Date().toISOString(), ...options })
  if (!result.ok) throw new Error(result.error)
  return result.state
}
const readyState = id => ['CREATED', 'VALIDATING', 'READY'].reduce((s, to) => move(s, to), createTaskState(id))

/** Local durable state. Each state change and its event commit together. */
export class ForgeStore {
  constructor(filename) {
    this.db = new DatabaseSync(filename)
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;')
    this.transaction(() => {
      const version = this.db.prepare('PRAGMA user_version').get().user_version
      if (version > 4) throw new Error(`Unsupported database version ${version}`)
      if (version === 4) return
      if (version === 0) this.db.exec(`
        CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL);
        CREATE TABLE tasks (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
          title TEXT NOT NULL, state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
          lease_token TEXT, lease_until INTEGER);
        CREATE TABLE dependencies (task_id TEXT NOT NULL REFERENCES tasks(id),
          dependency_id TEXT NOT NULL REFERENCES tasks(id), PRIMARY KEY(task_id, dependency_id));
        CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id),
          type TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL);
        CREATE TABLE artifacts (project_id TEXT NOT NULL REFERENCES projects(id), hash TEXT NOT NULL,
          media_type TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY(project_id, hash));
        CREATE TABLE checkpoints (id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
          schema_version INTEGER NOT NULL, snapshot TEXT NOT NULL, created_at INTEGER NOT NULL);
        PRAGMA user_version = 1;
      `)
      if (version < 2) this.db.exec(`
        CREATE TABLE evidence (project_id TEXT NOT NULL REFERENCES projects(id), id TEXT NOT NULL,
          record TEXT NOT NULL, artifact_hash TEXT, PRIMARY KEY(project_id,id),
          FOREIGN KEY(project_id,artifact_hash) REFERENCES artifacts(project_id,hash));
        CREATE TABLE evidence_verifications (project_id TEXT NOT NULL, id TEXT NOT NULL,
          evidence_id TEXT NOT NULL, verifier TEXT NOT NULL, result TEXT NOT NULL,
          created_at INTEGER NOT NULL, PRIMARY KEY(project_id,id),
          FOREIGN KEY(project_id,evidence_id) REFERENCES evidence(project_id,id));
        PRAGMA user_version = 2;
      `)
      if (version < 3) {
      this.db.exec('ALTER TABLE tasks ADD COLUMN task_state TEXT;')
      const save = this.db.prepare('UPDATE tasks SET task_state=? WHERE id=?')
      for (const task of this.db.prepare('SELECT id,state,attempts FROM tasks').all()) {
        let state = readyState(task.id)
        const reason = 'Imported legacy state; prior run history unavailable'
        if (['running', 'succeeded', 'failed'].includes(task.state)) {
          state = move(state, 'RUNNING', { runId: `legacy:${task.id}:${task.attempts}`, reason })
          if (task.state !== 'running') state = move(state, task.state.toUpperCase(), { reason })
        }
        save.run(JSON.stringify(state), task.id)
      }
      this.db.exec('PRAGMA user_version = 3;')
      }
      this.db.exec(`
        CREATE VIRTUAL TABLE evidence_search USING fts5(project_id UNINDEXED, id UNINDEXED, claim);
        INSERT INTO evidence_search(project_id,id,claim)
          SELECT project_id,id,json_extract(record,'$.evidence.claim') FROM evidence;
        CREATE TRIGGER evidence_search_insert AFTER INSERT ON evidence BEGIN
          INSERT INTO evidence_search(project_id,id,claim)
            VALUES(new.project_id,new.id,json_extract(new.record,'$.evidence.claim'));
        END;
        PRAGMA user_version = 4;
      `)
    })
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  event(project, type, payload) {
    this.db.prepare('INSERT INTO events(project_id,type,payload,created_at) VALUES(?,?,?,?)')
      .run(project, type, JSON.stringify(payload), Date.now())
  }

  createProject(name, id = randomUUID()) {
    requireText(name, 'name'); requireText(id, 'id')
    return this.transaction(() => {
      this.db.prepare('INSERT INTO projects(id,name) VALUES(?,?)').run(id, name)
      this.event(id, 'project.created', { id, name })
      return id
    })
  }

  getProject(id) {
    requireText(id, 'id')
    const row = this.db.prepare('SELECT id,name FROM projects WHERE id=?').get(id)
    return row === undefined ? null : row
  }

  /** Add a batch atomically, validating dependencies and cycles before writing. */
  addTasks(project, tasks) {
    if (!Array.isArray(tasks) || !tasks.length) throw new TypeError('tasks must be a nonempty array')
    return this.transaction(() => {
      if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      const existing = this.db.prepare('SELECT id FROM tasks WHERE project_id=?').all(project)
      const known = new Set(existing.map(t => t.id))
      const batch = new Map()
      for (const task of tasks) {
        requireText(task.id, 'task.id'); requireText(task.title, 'task.title')
        if (known.has(task.id) || batch.has(task.id)) throw new Error('Duplicate task id')
        const deps = task.dependencies ?? []
        if (!Array.isArray(deps) || new Set(deps).size !== deps.length) throw new Error('Invalid dependencies')
        batch.set(task.id, deps)
      }
      const visiting = new Set(), visited = new Set()
      const visit = (id) => {
        if (known.has(id) || visited.has(id)) return
        if (!batch.has(id)) throw new Error(`Unknown or cross-project dependency: ${id}`)
        if (visiting.has(id)) throw new Error('Dependency cycle')
        visiting.add(id)
        for (const dep of batch.get(id)) visit(dep)
        visiting.delete(id); visited.add(id)
      }
      for (const id of batch.keys()) visit(id)
      const insert = this.db.prepare("INSERT INTO tasks(id,project_id,title,state,task_state) VALUES(?,?,?,'pending',?)")
      for (const task of tasks) insert.run(task.id, project, task.title, JSON.stringify(readyState(task.id)))
      const link = this.db.prepare('INSERT INTO dependencies(task_id,dependency_id) VALUES(?,?)')
      for (const [id, deps] of batch) for (const dep of deps) link.run(id, dep)
      this.event(project, 'tasks.added', tasks.map(t => t.id))
    })
  }

  /** Claim one ready task. An expired lease must be explicitly recovered. */
  claim(project, leaseMs = 60000, taskIds) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 86400000) throw new Error('Invalid lease duration')
    if (taskIds !== undefined && (!Array.isArray(taskIds) || taskIds.length > 1000 || taskIds.some(id => typeof id !== 'string'))) {
      throw new Error('Invalid task selection')
    }
    if (taskIds?.length === 0) return null
    return this.transaction(() => {
      this.#promoteRetries(project, taskIds)
      const task = this.db.prepare(`SELECT t.* FROM tasks t WHERE t.project_id=? AND t.state='pending'
        ${taskIds ? 'AND t.id IN (' + taskIds.map(() => '?').join(',') + ')' : ''}
        AND NOT EXISTS (SELECT 1 FROM dependencies d JOIN tasks p ON p.id=d.dependency_id
          WHERE d.task_id=t.id AND p.state!='succeeded') ORDER BY t.rowid LIMIT 1`).get(project, ...(taskIds ?? []))
      if (!task) return null
      const token = randomUUID(), runId = randomUUID(), until = Date.now() + leaseMs
      const state = move(JSON.parse(task.task_state), 'RUNNING', { runId })
      this.db.prepare("UPDATE tasks SET state='running',attempts=attempts+1,lease_token=?,lease_until=?,task_state=? WHERE id=?")
        .run(token, until, JSON.stringify(state), task.id)
      this.event(project, 'task.claimed', { id: task.id, attempt: task.attempts + 1, runId })
      return { id: task.id, title: task.title, token, until, runId, attempt: task.attempts + 1 }
    })
  }

  #promoteRetries(project, taskIds) {
    const now = Date.now()
    const rows = this.db.prepare(`SELECT id,task_state FROM tasks WHERE project_id=? AND state='retry_wait'
      ${taskIds ? 'AND id IN (' + taskIds.map(() => '?').join(',') + ')' : ''}`).all(project, ...(taskIds ?? []))
    const update = this.db.prepare("UPDATE tasks SET state='pending',task_state=? WHERE project_id=? AND id=? AND state='retry_wait'")
    for (const row of rows) {
      const parsed = JSON.parse(row.task_state)
      if (!Number.isSafeInteger(parsed.nextRetryAt) || parsed.nextRetryAt > now) continue
      let next = move(parsed, 'READY', { reason: 'Retry backoff elapsed' })
      next = { ...next }
      delete next.nextRetryAt
      if (update.run(JSON.stringify(next), project, row.id).changes === 1) {
        this.event(project, 'task.retry_ready', { id: row.id })
      }
    }
  }

  /** Earliest scheduled retry wall-clock time, or null when none is waiting. */
  nextRetryAt(project, taskIds) {
    requireText(project, 'project')
    if (taskIds !== undefined && (!Array.isArray(taskIds) || taskIds.some((id) => typeof id !== 'string'))) {
      throw new Error('Invalid task selection')
    }
    const row = this.db.prepare(`SELECT MIN(CAST(json_extract(task_state,'$.nextRetryAt') AS INTEGER)) AS next
      FROM tasks WHERE project_id=? AND state='retry_wait'
      ${taskIds?.length ? 'AND id IN (' + taskIds.map(() => '?').join(',') + ')' : ''}`)
      .get(project, ...(taskIds ?? []))
    return Number.isSafeInteger(row?.next) ? row.next : null
  }

  /** Recompute dependency-blocked tasks and unblock tasks whose blockers recovered. */
  reconcileDependencies(project) {
    return this.transaction(() => this.#reconcileDependencies(project))
  }

  #reconcileDependencies(project) {
    if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
    const rows = this.db.prepare('SELECT id,state,task_state FROM tasks WHERE project_id=? ORDER BY rowid').all(project)
    const deps = new Map(rows.map((row) => [row.id, []]))
    for (const edge of this.db.prepare(`SELECT d.task_id,d.dependency_id FROM dependencies d
      JOIN tasks t ON t.id=d.task_id WHERE t.project_id=? ORDER BY d.task_id,d.dependency_id`).all(project)) {
      deps.get(edge.task_id)?.push(edge.dependency_id)
    }
    const byId = new Map(rows.map((row) => [row.id, {
      id: row.id, state: row.state, stateData: JSON.parse(row.task_state),
    }]))
    const saveState = this.db.prepare('UPDATE tasks SET state=?,task_state=? WHERE project_id=? AND id=?')
    const badIds = () => new Set([...byId.values()].filter((task) => FAILURE_STATES.has(task.state)).map((task) => task.id))
    let bad = badIds()
    const unblocked = []
    const blocked = []

    // Unblock dependency-blocked tasks after their failed/blocked ancestors recover.
    let unblockedChanged = true
    while (unblockedChanged) {
      unblockedChanged = false
      for (const task of byId.values()) {
        if (task.state !== 'blocked' || task.stateData.uncertain === true) continue
        if (!Array.isArray(task.stateData.blockedBy) || task.stateData.blockedBy.length === 0) continue
        if ((deps.get(task.id) ?? []).some((id) => bad.has(id))) continue
        const { blockedBy: _blockedBy, blockedReason: _reason, ...clean } = task.stateData
        const next = move(clean, 'READY', { reason: 'Dependencies recovered' })
        saveState.run('pending', JSON.stringify(next), project, task.id)
        this.event(project, 'task.unblocked', { id: task.id, reason: 'Dependencies recovered' })
        task.state = 'pending'
        task.stateData = next
        bad.delete(task.id)
        unblocked.push(task.id)
        unblockedChanged = true
      }
    }

    // Propagate failure/blocking to every downstream task until stable.
    let changed = true
    while (changed) {
      changed = false
      for (const task of byId.values()) {
        if (task.state !== 'pending' || task.stateData.status !== 'READY') continue
        if (!(deps.get(task.id) ?? []).some((id) => bad.has(id))) continue
        const blockers = []
        const seen = new Set()
        const walk = (id) => {
          for (const dependency of deps.get(id) ?? []) {
            if (!bad.has(dependency) || seen.has(dependency)) continue
            seen.add(dependency)
            blockers.push(dependency)
            walk(dependency)
          }
        }
        walk(task.id)
        if (blockers.length === 0) continue
        const next = move(task.stateData, 'BLOCKED', { reason: 'Dependency failed or blocked' })
        next.blockedBy = blockers
        next.blockedReason = 'Dependency failed or blocked'
        saveState.run('blocked', JSON.stringify(next), project, task.id)
        this.event(project, 'task.blocked', { id: task.id, blockedBy: blockers })
        task.state = 'blocked'
        task.stateData = next
        bad.add(task.id)
        blocked.push(task.id)
        changed = true
      }
    }

    // Refresh transitive root causes on tasks already blocked by dependencies.
    for (const task of byId.values()) {
      if (task.state !== 'blocked' || task.stateData.uncertain === true) continue
      const existing = Array.isArray(task.stateData.blockedBy) ? task.stateData.blockedBy : []
      if (existing.length === 0) continue
      const blockers = []
      const seen = new Set()
      const walk = (id) => {
        for (const dependency of deps.get(id) ?? []) {
          if (!bad.has(dependency) || seen.has(dependency)) continue
          seen.add(dependency)
          blockers.push(dependency)
          walk(dependency)
        }
      }
      walk(task.id)
      if (JSON.stringify(blockers) !== JSON.stringify(existing)) {
        const next = { ...task.stateData, blockedBy: blockers }
        saveState.run('blocked', JSON.stringify(next), project, task.id)
        this.event(project, 'task.blocked', { id: task.id, blockedBy: blockers, updated: true })
        task.stateData = next
      }
    }
    return { blocked, unblocked }
  }

  finish(project, id, token, success, artifactHash = null, options = {}) {
    if (typeof success !== 'boolean') throw new TypeError('success must be boolean')
    return this.transaction(() => {
      const finished = this.#finish(project, id, token, success, artifactHash, options)
      this.#reconcileDependencies(project)
      return finished
    })
  }

  #finish(project, id, token, success, artifactHash, options = {}) {
      if (artifactHash !== null && !this.db.prepare('SELECT hash FROM artifacts WHERE project_id=? AND hash=?').get(project, artifactHash)) {
        throw new Error('Unknown artifact')
      }
      const timedOut = !success && options?.timedOut === true
      const state = success ? 'succeeded' : timedOut ? 'timed_out' : 'failed'
      const task = this.db.prepare("SELECT task_state FROM tasks WHERE project_id=? AND id=? AND state='running' AND lease_token=? AND lease_until>?")
        .get(project, id, token, Date.now())
      if (!task) throw new Error('Invalid or expired task lease')
      let next = move(JSON.parse(task.task_state), state.toUpperCase(), {
        reason: options?.reason,
        actor: options?.actor,
      })
      if (success && options?.verification) {
        next = { ...next, verification: { ...options.verification } }
      }
      if (!success) {
        next = {
          ...next,
          ...(options?.errorClass ? { lastErrorClass: String(options.errorClass) } : {}),
          ...(options?.reason ? { lastError: String(options.reason) } : {}),
          ...(options?.cancelConfirmed !== undefined ? { cancelConfirmed: options.cancelConfirmed } : {}),
          ...(options?.uncertain ? { uncertain: true } : {}),
        }
      }
      const result = this.db.prepare(`UPDATE tasks SET state=?,lease_token=NULL,lease_until=NULL,task_state=?
        WHERE project_id=? AND id=? AND state='running' AND lease_token=? AND lease_until>?`)
        .run(state, JSON.stringify(next), project, id, token, Date.now())
      if (result.changes !== 1) throw new Error('Invalid or expired task lease')
      this.event(project, 'task.finished', {
        id, state, artifactHash,
        ...(options?.reason ? { reason: String(options.reason) } : {}),
        ...(options?.errorClass ? { errorClass: String(options.errorClass) } : {}),
        ...(timedOut ? { timedOut: true } : {}),
        ...(options?.cancelConfirmed !== undefined ? { cancelConfirmed: options.cancelConfirmed } : {}),
        ...(options?.uncertain ? { uncertain: true } : {}),
        ...(success && options?.verification ? { verification: { ...options.verification } } : {}),
      })
      return next
  }

  /** Register the output and finish the leased task in one transaction. */
  complete(project, id, token, content, mediaType = 'application/json', options = {}) {
    requireText(mediaType, 'mediaType')
    const bytes = Buffer.from(content), digest = hash(bytes)
    return this.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO artifacts(project_id,hash,media_type,content) VALUES(?,?,?,?)')
        .run(project, digest, mediaType, bytes)
      this.#finish(project, id, token, true, digest, options)
      this.event(project, 'artifact.registered', { hash: digest, size: bytes.length })
      if (options?.verification) {
        this.event(project, 'task.verified', {
          id, artifactHash: digest, ...options.verification,
        })
      }
      this.#reconcileDependencies(project)
      return digest
    })
  }

  /** Read only the direct, successful dependencies of a task in this project. */
  getDependencyResults(project, id) {
    if (!this.db.prepare('SELECT id FROM tasks WHERE project_id=? AND id=?').get(project, id)) throw new Error('Unknown task')
    const rows = this.db.prepare(`SELECT p.id, e.payload, a.hash, a.media_type, a.content
      FROM dependencies d JOIN tasks p ON p.id=d.dependency_id
      LEFT JOIN events e ON e.project_id=p.project_id AND e.type='task.finished'
        AND json_extract(e.payload,'$.id')=p.id AND json_extract(e.payload,'$.state')='succeeded'
      LEFT JOIN artifacts a ON a.project_id=p.project_id AND a.hash=json_extract(e.payload,'$.artifactHash')
      WHERE d.task_id=? AND p.project_id=? AND p.state='succeeded' ORDER BY p.rowid`).all(id, project)
    return rows.map(row => {
      if (!row.hash || hash(row.content) !== row.hash) throw new Error('Dependency artifact missing or invalid')
      return { taskId: row.id, hash: row.hash, mediaType: row.media_type, content: Buffer.from(row.content) }
    })
  }

  recoverExpired(project) {
    return this.transaction(() => {
      const rows = this.db.prepare("SELECT id,task_state FROM tasks WHERE project_id=? AND state='running' AND lease_until<=?")
        .all(project, Date.now())
      const expired = rows.map(t => t.id)
      const reset = this.db.prepare("UPDATE tasks SET state='blocked',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=? AND state='running'")
      for (const row of rows) {
        let next = move(JSON.parse(row.task_state), 'BLOCKED', { reason: 'Lease expired; execution state unknown' })
        next = { ...next, uncertain: true, recoveryBlocked: true, leaseExpired: true }
        reset.run(JSON.stringify(next), project, row.id)
      }
      if (expired.length) {
        this.event(project, 'tasks.recovered', {
          ids: expired, blocked: true, reason: 'Lease expired; execution state unknown',
        })
        this.#reconcileDependencies(project)
      }
      return expired
    })
  }

  getTaskState(project, id) {
    const row = this.db.prepare('SELECT task_state FROM tasks WHERE project_id=? AND id=?').get(project, id)
    if (!row) throw new Error('Unknown task')
    return JSON.parse(row.task_state)
  }

  /** Renew only a live worker lease and record its heartbeat. */
  heartbeat(project, id, token, leaseMs = 60000) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 86400000) throw new Error('Invalid lease duration')
    return this.transaction(() => {
      const until = Date.now() + leaseMs
      const changed = this.db.prepare(`UPDATE tasks SET lease_until=? WHERE project_id=? AND id=?
        AND state='running' AND lease_token=? AND lease_until>?`).run(until, project, id, token, Date.now())
      if (changed.changes !== 1) throw new Error('Invalid or expired task lease')
      this.event(project, 'task.heartbeat', { id, until })
      return until
    })
  }

  /** Pause invalidates the worker lease. Resume creates a new run on the next claim. */
  pause(project, id, token, options = {}) {
    return this.transaction(() => {
      const row = this.db.prepare(`SELECT state,task_state FROM tasks WHERE project_id=? AND id=? AND lease_token=?
        AND ((state='running' AND lease_until>?) OR state='cancel_requested')`).get(project, id, token, Date.now())
      if (!row) throw new Error('Invalid or expired task lease')
      let next = move(JSON.parse(row.task_state), 'PAUSED', { reason: options.reason ?? 'Paused' })
      if (options.uncertain) next = { ...next, uncertain: true, cancelConfirmed: false }
      if (options.cancelRequested) next = { ...next, cancelRequested: true }
      this.db.prepare("UPDATE tasks SET state='paused',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.paused', { id, ...(options.uncertain ? { uncertain: true } : {}) })
      this.#reconcileDependencies(project)
      return next
    })
  }

  /** Ask a running task to cancel and wait for an explicit adapter confirmation. */
  requestCancel(project, id, token, reason = 'Cancellation requested') {
    return this.transaction(() => {
      const row = this.db.prepare("SELECT task_state FROM tasks WHERE project_id=? AND id=? AND state='running' AND lease_token=? AND lease_until>?")
        .get(project, id, token, Date.now())
      if (!row) throw new Error('Invalid or expired task lease')
      const next = move(JSON.parse(row.task_state), 'CANCEL_REQUESTED', { reason })
      this.db.prepare("UPDATE tasks SET state='cancel_requested',task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.cancel_requested', { id, reason })
      return next
    })
  }

  /** Only an explicit adapter confirmation may move CANCEL_REQUESTED to CANCELLED. */
  confirmCancel(project, id, token) {
    return this.transaction(() => {
      const row = this.db.prepare("SELECT task_state FROM tasks WHERE project_id=? AND id=? AND state='cancel_requested' AND lease_token=?")
        .get(project, id, token)
      if (!row) throw new Error('Cancellation is not pending for this task')
      const next = move(JSON.parse(row.task_state), 'CANCELLED', { reason: 'Adapter confirmed cancellation' })
      this.db.prepare("UPDATE tasks SET state='cancelled',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.cancelled', { id, confirmed: true })
      this.#reconcileDependencies(project)
      return next
    })
  }

  /** Mark a task as requiring a new plan/revision; the current plan is retained. */
  needsReplan(project, id, token, options = {}) {
    return this.transaction(() => {
      const row = this.db.prepare("SELECT task_state FROM tasks WHERE project_id=? AND id=? AND state='running' AND lease_token=? AND lease_until>?")
        .get(project, id, token, Date.now())
      if (!row) throw new Error('Invalid or expired task lease')
      const reason = typeof options.reason === 'string' && options.reason.trim() !== ''
        ? options.reason : 'Task requires replanning'
      let next = move(JSON.parse(row.task_state), 'NEEDS_REPLAN', { reason })
      next.replanReason = reason
      if (typeof options.errorCode === 'string' && options.errorCode !== '') next.errorCode = options.errorCode
      this.db.prepare("UPDATE tasks SET state='needs_replan',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.needs_replan', {
        id, reason, ...(options.errorCode ? { errorCode: options.errorCode } : {}),
      })
      this.#reconcileDependencies(project)
      return next
    })
  }

  /** Explicitly resume a paused task or retry a failed one within an attempt budget. */
  requeue(project, id, maxAttempts = 3, options = {}) {
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) throw new Error('Invalid attempt budget')
    const delayMs = options?.delayMs ?? 0
    if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 300000) throw new Error('Invalid retry delay')
    return this.transaction(() => {
      const row = this.db.prepare('SELECT state,attempts,task_state FROM tasks WHERE project_id=? AND id=?').get(project, id)
      if (!row || !['paused', 'failed', 'blocked', 'timed_out'].includes(row.state)) throw new Error('Task cannot be requeued')
      if (row.attempts >= maxAttempts) throw new Error('Attempt budget exhausted')
      const { blockedBy: _blockedBy, blockedReason: _blockedReason, uncertain: _uncertain,
        recoveryBlocked: _recoveryBlocked, leaseExpired: _leaseExpired, ...clean } = JSON.parse(row.task_state)
      let next = move(clean, 'READY', { reason: delayMs > 0 ? 'Retry scheduled' : 'Explicit requeue' })
      if (delayMs > 0) {
        next = move(next, 'RETRY_WAIT', { reason: 'Retry backoff' })
        next = { ...next, nextRetryAt: Date.now() + delayMs }
        this.db.prepare("UPDATE tasks SET state='retry_wait',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
          .run(JSON.stringify(next), project, id)
        this.event(project, 'task.retry_wait', { id, fromState: row.state, delayMs, retryAt: next.nextRetryAt })
      } else {
        this.db.prepare("UPDATE tasks SET state='pending',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
          .run(JSON.stringify(next), project, id)
      }
      this.event(project, 'task.requeued', { id, fromState: row.state, delayed: delayMs > 0 })
      this.#reconcileDependencies(project)
      return next
    })
  }

  /** Host-authorized cancellation invalidates any outstanding lease. */
  cancel(project, id) {
    return this.transaction(() => {
      const row = this.db.prepare('SELECT task_state FROM tasks WHERE project_id=? AND id=?').get(project, id)
      if (!row) throw new Error('Unknown task')
      const next = move(JSON.parse(row.task_state), 'CANCELLED')
      this.db.prepare("UPDATE tasks SET state='cancelled',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.cancelled', { id })
      this.#reconcileDependencies(project)
      return next
    })
  }

  putArtifact(project, content, mediaType = 'application/octet-stream') {
    requireText(mediaType, 'mediaType')
    const bytes = Buffer.from(content), digest = hash(bytes)
    return this.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO artifacts(project_id,hash,media_type,content) VALUES(?,?,?,?)')
        .run(project, digest, mediaType, bytes)
      this.event(project, 'artifact.registered', { hash: digest, size: bytes.length })
      return digest
    })
  }

  getArtifact(project, hashValue) {
    requireText(project, 'project')
    requireText(hashValue, 'hash')
    const row = this.db.prepare('SELECT hash,media_type,content FROM artifacts WHERE project_id=? AND hash=?')
      .get(project, hashValue)
    if (row === undefined) return null
    return { hash: row.hash, mediaType: row.media_type, content: Buffer.from(row.content) }
  }

  /** Persist workflow metadata in the append-only event log (no schema change). */
  recordWorkflow(project, workflow) {
    requireText(project, 'project')
    if (workflow === null || typeof workflow !== 'object' || Array.isArray(workflow)) {
      throw new TypeError('workflow must be an object')
    }
    requireText(workflow.workflowId, 'workflowId')
    requireText(workflow.planId, 'planId')
    requireText(workflow.planHash, 'planHash')
    return this.transaction(() => {
      if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      this.event(project, 'workflow.created', workflow)
      return workflow
    })
  }

  getWorkflow(workflowId) {
    requireText(workflowId, 'workflowId')
    const row = this.db.prepare(`SELECT project_id,payload,created_at FROM events
      WHERE type='workflow.created' AND json_extract(payload,'$.workflowId')=? ORDER BY seq DESC LIMIT 1`)
      .get(workflowId)
    if (row === undefined) return null
    return { projectId: row.project_id, createdAt: row.created_at, ...JSON.parse(row.payload) }
  }

  /** Ordered task summaries for a known set of task ids, limited to one project. */
  listTaskSummaries(project, taskIds) {
    requireText(project, 'project')
    if (!Array.isArray(taskIds)) throw new TypeError('taskIds must be an array')
    if (taskIds.length > 1000 || taskIds.some((id) => typeof id !== 'string' || !id.trim())) {
      throw new TypeError('taskIds must contain at most 1000 nonempty strings')
    }
    if (taskIds.length === 0) return []
    const placeholders = taskIds.map(() => '?').join(',')
    const rows = this.db.prepare(`SELECT id,title,state,attempts,task_state,lease_until FROM tasks
      WHERE project_id=? AND id IN (${placeholders}) ORDER BY rowid`).all(project, ...taskIds)
    const byId = new Map(rows.map((row) => [row.id, row]))
    return taskIds.flatMap((id) => {
      const row = byId.get(id)
      if (row === undefined) return []
      return [{
        id: row.id,
        title: row.title,
        state: row.state,
        attempts: row.attempts,
        taskState: row.task_state === null ? null : JSON.parse(row.task_state),
        leaseUntil: row.lease_until,
      }]
    })
  }

  checkpoint(project) {
    return this.transaction(() => {
      if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      const createdAt = Date.now()
      const id = randomUUID()
      // Record the checkpoint event before snapshotting so a freshly created
      // checkpoint is immediately current and never stale against its own event.
      this.event(project, 'checkpoint.created', { id })
      const eventSeq = this.db.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE project_id=?').get(project).seq
      const snapshot = {
        dbVersion: 4,
        revision: eventSeq,
        createdAt,
        tasks: this.db.prepare('SELECT id,title,state,attempts,task_state FROM tasks WHERE project_id=? ORDER BY rowid').all(project)
          .map(({ task_state, ...task }) => ({ ...task, taskState: JSON.parse(task_state) })),
        dependencies: this.db.prepare(`SELECT d.* FROM dependencies d JOIN tasks t ON t.id=d.task_id
          WHERE t.project_id=? ORDER BY d.task_id,d.dependency_id`).all(project),
        artifacts: this.db.prepare('SELECT hash,media_type FROM artifacts WHERE project_id=? ORDER BY hash').all(project),
        evidence: this.db.prepare('SELECT id FROM evidence WHERE project_id=? ORDER BY id').all(project),
        verifications: this.db.prepare('SELECT id FROM evidence_verifications WHERE project_id=? ORDER BY id').all(project),
        eventSeq,
      }
      this.db.prepare('INSERT INTO checkpoints VALUES(?,?,?,?,?)').run(id, project, 1, JSON.stringify(snapshot), createdAt)
      return { id, schemaVersion: 1, snapshot }
    })
  }

  loadCheckpoint(project, id) {
    const row = this.db.prepare('SELECT schema_version,snapshot FROM checkpoints WHERE project_id=? AND id=?').get(project, id)
    if (!row) throw new Error('Unknown checkpoint')
    if (row.schema_version !== 1) throw new Error('Unsupported checkpoint version')
    const snapshot = JSON.parse(row.snapshot)
    if (snapshot.dbVersion !== undefined && snapshot.dbVersion !== 4) {
      throw new Error('Checkpoint database version mismatch')
    }
    return { id, schemaVersion: row.schema_version, snapshot }
  }

  /** Compare-and-swap guard: a checkpoint is current only when no event happened since it. */
  verifyCheckpoint(project, id) {
    const checkpoint = this.loadCheckpoint(project, id)
    const currentEventSeq = this.db.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE project_id=?').get(project).seq
    if (checkpoint.snapshot.eventSeq !== currentEventSeq) {
      throw new Error('Checkpoint is stale: newer events exist')
    }
    return { ...checkpoint, currentEventSeq }
  }

  close() { this.db.close() }
}
