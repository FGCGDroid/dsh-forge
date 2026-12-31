import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createTaskState, transition } from './task.js'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const DB_VERSION = 7
const APPROVALS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS approvals (
    project_id TEXT NOT NULL REFERENCES projects(id),
    digest TEXT NOT NULL,
    action TEXT NOT NULL,
    scope TEXT NOT NULL,
    actor TEXT,
    nonce_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    granted_at INTEGER NOT NULL,
    consumed_at INTEGER,
    PRIMARY KEY(project_id, digest)
  );
  CREATE INDEX IF NOT EXISTS approvals_expires ON approvals(project_id, expires_at);
  PRAGMA user_version = 5;
`
const KNOWLEDGE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS knowledge (
    project_id TEXT NOT NULL REFERENCES projects(id),
    id TEXT NOT NULL,
    record TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY(project_id, id)
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_search USING fts5(
    project_id UNINDEXED, id UNINDEXED, title, content
  );
  PRAGMA user_version = 6;
`
const ARTIFACT_FILES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS artifact_files (
    project_id TEXT NOT NULL REFERENCES projects(id),
    hash TEXT NOT NULL,
    path TEXT NOT NULL,
    size INTEGER NOT NULL,
    PRIMARY KEY(project_id, hash),
    FOREIGN KEY(project_id, hash) REFERENCES artifacts(project_id, hash)
  );
  PRAGMA user_version = 7;
`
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
  constructor(filename, options = {}) {
    this.db = new DatabaseSync(filename)
    this.artifactDirectory = typeof options?.artifactDirectory === 'string' && options.artifactDirectory.trim() !== ''
      ? resolve(options.artifactDirectory) : null
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;')
    this.transaction(() => {
      const version = this.db.prepare('PRAGMA user_version').get().user_version
      if (version > DB_VERSION) throw new Error(`Unsupported database version ${version}`)
      if (version === DB_VERSION) return
      if (version === 6) {
        this.db.exec(ARTIFACT_FILES_SCHEMA)
        return
      }
      if (version === 5) {
        this.db.exec(KNOWLEDGE_SCHEMA)
        this.db.exec(ARTIFACT_FILES_SCHEMA)
        return
      }
      if (version === 4) {
        this.db.exec(APPROVALS_SCHEMA)
        this.db.exec(KNOWLEDGE_SCHEMA)
        this.db.exec(ARTIFACT_FILES_SCHEMA)
        return
      }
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
      this.db.exec(APPROVALS_SCHEMA)
      this.db.exec(KNOWLEDGE_SCHEMA)
      this.db.exec(ARTIFACT_FILES_SCHEMA)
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

  event(project, type, payload, meta = {}) {
    const createdAt = Date.now()
    const eventId = randomUUID()
    const base = Array.isArray(payload)
      ? { items: payload }
      : payload !== null && typeof payload === 'object'
        ? { ...payload }
        : { value: payload ?? null }
    const isTaskEvent = type === 'task' || type.startsWith('task.')
    const taskIds = meta.taskIds ?? base.taskIds ?? (Array.isArray(base.ids) ? base.ids : null)
    const taskId = meta.taskId ?? base.taskId ??
      (isTaskEvent ? (base.id ?? (taskIds?.[0] ?? null)) : null)
    let workflowId = meta.workflowId ?? base.workflowId ?? base.planId ?? null
    if (workflowId === null && isTaskEvent && typeof taskId === 'string') {
      const row = this.db.prepare(`SELECT json_extract(task_state,'$.workflowId') AS workflowId
        FROM tasks WHERE project_id=? AND id=?`).get(project, taskId)
      workflowId = row?.workflowId ?? null
    }
    // Request correlation: prefer an explicit caller value, then the persisted
    // task/workflow context, so artifact, evidence, checkpoint and task events
    // that belong to a workflow carry the originating request id.
    let correlationId = meta.correlationId ?? base.correlationId ?? base.runId ?? null
    if (correlationId === null && typeof taskId === 'string') {
      const row = this.db.prepare(`SELECT json_extract(task_state,'$.correlationId') AS correlationId
        FROM tasks WHERE project_id=? AND id=?`).get(project, taskId)
      correlationId = row?.correlationId ?? null
    }
    if (correlationId === null && typeof workflowId === 'string') {
      const row = this.db.prepare(`SELECT json_extract(payload,'$.correlationId') AS correlationId
        FROM events WHERE project_id=? AND type='workflow.created'
          AND json_extract(payload,'$.workflowId')=? ORDER BY seq DESC LIMIT 1`).get(project, workflowId)
      correlationId = row?.correlationId ?? null
    }
    if (correlationId === null && (isTaskEvent || type === 'workflow.created')) correlationId = base.id ?? null
    const transitions = {
      'task.claimed': ['READY', 'RUNNING'],
      'task.retry_ready': ['RETRY_WAIT', 'READY'],
      'task.unblocked': ['BLOCKED', 'READY'],
      'task.paused': ['RUNNING', 'PAUSED'],
      'task.cancel_requested': ['RUNNING', 'CANCEL_REQUESTED'],
      'task.cancelled': ['CANCEL_REQUESTED', 'CANCELLED'],
      'task.needs_replan': ['RUNNING', 'NEEDS_REPLAN'],
      'task.retry_wait': [base.fromState ?? 'READY', 'RETRY_WAIT'],
      'task.requeued': [base.fromState ?? 'FAILED', 'READY'],
      'task.finished': ['RUNNING', String(base.state ?? '').toUpperCase() || null],
      'tasks.recovered': ['RUNNING', 'BLOCKED'],
    }
    const inferred = transitions[type] ?? (type === 'task.blocked'
      ? [base.updated ? 'BLOCKED' : 'READY', 'BLOCKED']
      : [null, null])
    const envelope = {
      ...base,
      eventId,
      workflowId,
      taskId,
      fromState: meta.fromState ?? (base.fromState ? String(base.fromState).toUpperCase() : inferred[0]),
      toState: meta.toState ?? inferred[1],
      timestamp: new Date(createdAt).toISOString(),
      actor: meta.actor ?? base.actor ?? 'system',
      reason: meta.reason ?? base.reason ?? null,
      correlationId,
      ...(taskIds ? { taskIds: [...taskIds] } : {}),
    }
    this.db.prepare('INSERT INTO events(project_id,type,payload,created_at) VALUES(?,?,?,?)')
      .run(project, type, JSON.stringify(envelope), createdAt)
  }

  createProject(name, id = randomUUID(), meta = {}) {
    requireText(name, 'name'); requireText(id, 'id')
    return this.transaction(() => {
      this.db.prepare('INSERT INTO projects(id,name) VALUES(?,?)').run(id, name)
      this.event(id, 'project.created', { id, name }, meta)
      return id
    })
  }

  getProject(id) {
    requireText(id, 'id')
    const row = this.db.prepare('SELECT id,name FROM projects WHERE id=?').get(id)
    return row === undefined ? null : row
  }

  listProjects() {
    return this.db.prepare('SELECT id,name FROM projects ORDER BY rowid').all()
  }

  /**
   * Persist a time-limited execution approval. Only a hash of the one-time
   * nonce is stored; the host keeps the approval token. Approvals survive
   * process restarts and are consumed atomically by consumeApproval().
   */
  saveApproval(project, approval) {
    requireText(project, 'project')
    if (approval === null || typeof approval !== 'object' || Array.isArray(approval)) {
      throw new TypeError('approval must be an object')
    }
    requireText(approval.action, 'approval.action')
    if (typeof approval.digest !== 'string' || !/^[a-f0-9]{64}$/.test(approval.digest)) {
      throw new Error('Invalid approval digest')
    }
    if (typeof approval.nonce !== 'string' || approval.nonce.trim() === '') {
      throw new Error('Approval nonce is required')
    }
    const expires = typeof approval.expires_at === 'string' ? Date.parse(approval.expires_at) : NaN
    const granted = typeof approval.granted_at === 'string' ? Date.parse(approval.granted_at) : NaN
    if (!Number.isFinite(expires) || !Number.isFinite(granted)) {
      throw new Error('Approval requires valid granted_at and expires_at')
    }
    const scope = JSON.stringify(approval.scope ?? null)
    const nonceHash = hash(Buffer.from(approval.nonce, 'utf8'))
    this.transaction(() => {
      if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      this.db.prepare(`INSERT INTO approvals(project_id,digest,action,scope,actor,nonce_hash,expires_at,granted_at,consumed_at)
        VALUES(?,?,?,?,?,?,?,?,NULL)
        ON CONFLICT(project_id,digest) DO UPDATE SET action=excluded.action,scope=excluded.scope,actor=excluded.actor,
          nonce_hash=excluded.nonce_hash,expires_at=excluded.expires_at,granted_at=excluded.granted_at,consumed_at=NULL`)
        .run(project, approval.digest, approval.action, scope,
          typeof approval.actor === 'string' ? approval.actor : null, nonceHash, expires, granted)
    })
    return { digest: approval.digest, expires_at: new Date(expires).toISOString() }
  }

  /**
   * Atomically consume an approval once across processes. Expired and already
   * consumed approvals are rejected without revealing the stored nonce hash.
   */
  consumeApproval(project, digest, now = Date.now()) {
    requireText(project, 'project')
    requireText(digest, 'digest')
    return this.transaction(() => {
      const row = this.db.prepare(`SELECT action,scope,actor,nonce_hash,expires_at,granted_at
        FROM approvals WHERE project_id=? AND digest=?`).get(project, digest)
      if (!row) return { ok: false, reason_code: 'APPROVAL_MISSING' }
      if (row.expires_at <= now) return { ok: false, reason_code: 'APPROVAL_EXPIRED' }
      const changed = this.db.prepare(`UPDATE approvals SET consumed_at=?
        WHERE project_id=? AND digest=? AND consumed_at IS NULL AND expires_at>?`)
        .run(now, project, digest, now)
      if (changed.changes !== 1) return { ok: false, reason_code: 'APPROVAL_REPLAYED' }
      return {
        ok: true,
        approval: {
          action: row.action, scope: JSON.parse(row.scope), actor: row.actor,
          nonce: row.nonce_hash, digest,
          granted_at: new Date(row.granted_at).toISOString(),
          expires_at: new Date(row.expires_at).toISOString(),
        },
      }
    })
  }

  listApprovals(project) {
    requireText(project, 'project')
    return this.db.prepare(`SELECT digest,action,scope,actor,expires_at,granted_at,consumed_at
      FROM approvals WHERE project_id=? ORDER BY granted_at`).all(project).map((row) => ({
      digest: row.digest,
      action: row.action,
      scope: JSON.parse(row.scope),
      actor: row.actor,
      expires_at: new Date(row.expires_at).toISOString(),
      granted_at: new Date(row.granted_at).toISOString(),
      consumed_at: row.consumed_at === null ? null : new Date(row.consumed_at).toISOString(),
    }))
  }

  /** Add a batch atomically, validating dependencies and cycles before writing. */
  addTasks(project, tasks, meta = {}) {
    if (!Array.isArray(tasks) || !tasks.length) throw new TypeError('tasks must be a nonempty array')
    if (meta?.maxAttempts !== undefined &&
        (!Number.isSafeInteger(meta.maxAttempts) || meta.maxAttempts < 1 || meta.maxAttempts > 100)) {
      throw new Error('Invalid attempt budget')
    }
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
      for (const task of tasks) {
        const state = readyState(task.id)
        insert.run(task.id, project, task.title, JSON.stringify({
          ...state,
          ...(typeof meta.workflowId === 'string' ? { workflowId: meta.workflowId } : {}),
          ...(Number.isSafeInteger(meta.maxAttempts) ? { maxAttempts: meta.maxAttempts } : {}),
          ...(typeof meta.correlationId === 'string' && meta.correlationId.trim() !== ''
            ? { correlationId: meta.correlationId } : {}),
        }))
      }
      const link = this.db.prepare('INSERT INTO dependencies(task_id,dependency_id) VALUES(?,?)')
      for (const [id, deps] of batch) for (const dep of deps) link.run(id, dep)
      this.event(project, 'tasks.added', tasks.map(t => t.id), {
        workflowId: meta.workflowId,
        ...(typeof meta.correlationId === 'string' ? { correlationId: meta.correlationId } : {}),
      })
    })
  }

  /** Claim one ready task. An expired lease must be explicitly recovered. */
  claim(project, leaseMs = 60000, taskIds, options = {}) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 86400000) throw new Error('Invalid lease duration')
    if (taskIds !== undefined && (!Array.isArray(taskIds) || taskIds.length > 1000 || taskIds.some(id => typeof id !== 'string'))) {
      throw new Error('Invalid task selection')
    }
    if (options !== null && typeof options === 'object' && options.maxAttempts !== undefined &&
        (!Number.isSafeInteger(options.maxAttempts) || options.maxAttempts < 1 || options.maxAttempts > 100)) {
      throw new Error('Invalid attempt budget')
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
      const parsed = JSON.parse(task.task_state)
      const persistedMax = Number.isSafeInteger(parsed.maxAttempts) ? parsed.maxAttempts : null
      const requestedMax = Number.isSafeInteger(options?.maxAttempts) ? options.maxAttempts : null
      const effectiveMax = persistedMax === null
        ? requestedMax
        : requestedMax === null ? persistedMax : Math.max(persistedMax, requestedMax)
      const state = {
        ...move(parsed, 'RUNNING', { runId }),
        currentRunId: runId,
        leaseExpiresAt: new Date(until).toISOString(),
        ...(effectiveMax !== null ? { maxAttempts: effectiveMax } : {}),
      }
      this.db.prepare("UPDATE tasks SET state='running',attempts=attempts+1,lease_token=?,lease_until=?,task_state=? WHERE id=?")
        .run(token, until, JSON.stringify(state), task.id)
      this.event(project, 'task.claimed', { id: task.id, attempt: task.attempts + 1, runId }, {
        fromState: 'READY', toState: 'RUNNING', actor: 'runtime',
        correlationId: parsed.correlationId ?? runId,
      })
      return {
        id: task.id, title: task.title, token, until, runId, attempt: task.attempts + 1,
        ...(typeof parsed.correlationId === 'string' ? { correlationId: parsed.correlationId } : {}),
        ...(typeof parsed.workflowId === 'string' ? { workflowId: parsed.workflowId } : {}),
      }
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
        this.event(project, 'task.retry_ready', { id: row.id }, {
          fromState: 'RETRY_WAIT', toState: 'READY', actor: 'runtime', reason: 'Retry backoff elapsed',
        })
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
      const current = JSON.parse(task.task_state)
      if (options?.executionId !== undefined && current.currentRunId !== options.executionId) {
        throw new Error('Stale execution id: result does not belong to the current run')
      }
      let next = move(current, state.toUpperCase(), {
        reason: options?.reason,
        actor: options?.actor,
      })
      const { leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId, ...withoutLease } = next
      next = withoutLease
      if (success) {
        const {
          lastErrorClass: _lastErrorClass, lastError: _lastError, nextRetryAt: _nextRetryAt,
          errorCode: _errorCode, replanReason: _replanReason, uncertain: _uncertain,
          cancelRequested: _cancelRequested, cancelConfirmed: _cancelConfirmed,
          recoveryBlocked: _recoveryBlocked, leaseExpired: _leaseExpired, ...cleanSuccess
        } = next
        next = cleanSuccess
      }
      const correlationId = next.correlationId ?? next.runs.at(-1)?.id ?? null
      if (success && options?.verification) {
        next = { ...next, verification: { ...options.verification } }
      }
      if (success && options?.inputs) {
        next = { ...next, inputs: { ...options.inputs } }
      }
      if (success && Array.isArray(options?.collectedArtifacts) && options.collectedArtifacts.length > 0) {
        next = { ...next, collectedArtifacts: options.collectedArtifacts.map((item) => ({ ...item })) }
      }
      if (success && typeof options?.artifactContractDigest === 'string') {
        next = { ...next, artifactContractDigest: options.artifactContractDigest }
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
        ...(success && options?.inputs ? { inputs: { ...options.inputs } } : {}),
        ...(success && Array.isArray(options?.collectedArtifacts) && options.collectedArtifacts.length > 0
          ? { collectedArtifacts: options.collectedArtifacts.map((item) => ({ ...item })) } : {}),
        ...(success && typeof options?.artifactContractDigest === 'string'
          ? { artifactContractDigest: options.artifactContractDigest } : {}),
      }, {
        fromState: 'RUNNING', toState: state.toUpperCase(), actor: options?.actor ?? 'runtime',
        reason: options?.reason ?? null, correlationId,
      })
      return next
  }

  /** Register the output and finish the leased task in one transaction. */
  complete(project, id, token, content, mediaType = 'application/json', options = {}) {
    requireText(mediaType, 'mediaType')
    const bytes = Buffer.from(content), digest = hash(bytes)
    return this.transaction(() => {
      const collected = []
      if (options?.additionalArtifacts !== undefined) {
        if (!Array.isArray(options.additionalArtifacts)) throw new Error('additionalArtifacts must be an array')
        for (const item of options.additionalArtifacts) {
          if (!item || typeof item !== 'object' || item.content === undefined) {
            throw new Error('Invalid collected artifact')
          }
          const artifactType = typeof item.mediaType === 'string' && item.mediaType.trim() !== ''
            ? item.mediaType.trim() : 'application/octet-stream'
          const artifactBytes = Buffer.from(item.content)
          const artifactHash = hash(artifactBytes)
          this.#insertArtifact(project, artifactHash, artifactType, artifactBytes)
          collected.push({
            ...(typeof item.name === 'string' && item.name.trim() !== '' ? { name: item.name.trim() } : {}),
            hash: artifactHash, mediaType: artifactType, size: artifactBytes.length,
          })
        }
      }
      this.#insertArtifact(project, digest, mediaType, bytes)
      this.#finish(project, id, token, true, digest, {
        ...options,
        ...(collected.length > 0 ? { collectedArtifacts: collected } : {}),
      })
      this.event(project, 'artifact.registered', { hash: digest, size: bytes.length }, {
        taskId: id, actor: 'runtime',
      })
      for (const item of collected) {
        this.event(project, 'artifact.registered', {
          hash: item.hash, size: item.size, mediaType: item.mediaType,
          ...(item.name ? { name: item.name } : {}),
        }, { taskId: id, actor: 'runtime' })
      }
      if (options?.verification) {
        this.event(project, 'task.verified', {
          id, artifactHash: digest, ...options.verification,
        }, { taskId: id, actor: options?.verification?.verifier ?? 'runtime' })
      }
      this.#reconcileDependencies(project)
      return digest
    })
  }

  /** Read only the direct, successful dependencies of a task in this project. */
  getDependencyResults(project, id) {
    if (!this.db.prepare('SELECT id FROM tasks WHERE project_id=? AND id=?').get(project, id)) throw new Error('Unknown task')
    const rows = this.db.prepare(`SELECT p.id, e.payload, a.hash, a.media_type
      FROM dependencies d JOIN tasks p ON p.id=d.dependency_id
      LEFT JOIN events e ON e.project_id=p.project_id AND e.type='task.finished'
        AND json_extract(e.payload,'$.id')=p.id AND json_extract(e.payload,'$.state')='succeeded'
      LEFT JOIN artifacts a ON a.project_id=p.project_id AND a.hash=json_extract(e.payload,'$.artifactHash')
      WHERE d.task_id=? AND p.project_id=? AND p.state='succeeded' ORDER BY p.rowid`).all(id, project)
    return rows.map(row => {
      if (!row.hash) throw new Error('Dependency artifact missing or invalid')
      const artifact = this.getArtifact(project, row.hash)
      if (!artifact) throw new Error('Dependency artifact missing or invalid')
      return { taskId: row.id, hash: row.hash, mediaType: row.media_type, content: artifact.content }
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
        const { leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId, ...withoutLease } = next
        next = { ...withoutLease, uncertain: true, recoveryBlocked: true, leaseExpired: true }
        reset.run(JSON.stringify(next), project, row.id)
      }
      if (expired.length) {
        this.event(project, 'tasks.recovered', {
          ids: expired, blocked: true, reason: 'Lease expired; execution state unknown',
        }, { fromState: 'RUNNING', toState: 'BLOCKED', actor: 'runtime', reason: 'Lease expired; execution state unknown' })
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
      const changed = this.db.prepare(`UPDATE tasks SET lease_until=?,task_state=json_set(task_state,'$.leaseExpiresAt',?)
        WHERE project_id=? AND id=? AND state='running' AND lease_token=? AND lease_until>?`)
        .run(until, new Date(until).toISOString(), project, id, token, Date.now())
      if (changed.changes !== 1) throw new Error('Invalid or expired task lease')
      this.event(project, 'task.heartbeat', { id, until }, { actor: 'runtime' })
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
      const { leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId, ...withoutLease } = next
      next = withoutLease
      if (options.uncertain) next = { ...next, uncertain: true, cancelConfirmed: false }
      if (options.cancelRequested) next = { ...next, cancelRequested: true }
      this.db.prepare("UPDATE tasks SET state='paused',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.paused', { id, ...(options.uncertain ? { uncertain: true } : {}) }, {
        fromState: row.state.toUpperCase(), toState: 'PAUSED', actor: options.actor ?? 'runtime',
        reason: options.reason ?? 'Paused',
      })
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
      this.event(project, 'task.cancel_requested', { id, reason }, {
        fromState: 'RUNNING', toState: 'CANCEL_REQUESTED', actor: 'runtime', reason,
      })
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
      const { leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId, ...withoutLease } = next
      this.db.prepare("UPDATE tasks SET state='cancelled',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(withoutLease), project, id)
      this.event(project, 'task.cancelled', { id, confirmed: true }, {
        fromState: 'CANCEL_REQUESTED', toState: 'CANCELLED', actor: 'runtime', reason: 'Adapter confirmed cancellation',
      })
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
      const current = JSON.parse(row.task_state)
      if (options.executionId !== undefined && current.currentRunId !== options.executionId) {
        throw new Error('Stale execution id: result does not belong to the current run')
      }
      let next = move(current, 'NEEDS_REPLAN', { reason })
      const { leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId, ...withoutLease } = next
      next = withoutLease
      next.replanReason = reason
      if (typeof options.errorCode === 'string' && options.errorCode !== '') next.errorCode = options.errorCode
      this.db.prepare("UPDATE tasks SET state='needs_replan',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.needs_replan', {
        id, reason, ...(options.errorCode ? { errorCode: options.errorCode } : {}),
      }, { fromState: 'RUNNING', toState: 'NEEDS_REPLAN', actor: 'runtime', reason })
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
      const parsedState = JSON.parse(row.task_state)
      if ((parsedState.uncertain === true || parsedState.recoveryBlocked === true ||
          parsedState.leaseExpired === true || parsedState.cancelRequested === true) &&
          options?.confirmStopped !== true) {
        throw new Error('Task execution state is uncertain; confirm the underlying execution stopped before requeue')
      }
      const { blockedBy: _blockedBy, blockedReason: _blockedReason, uncertain: _uncertain,
        recoveryBlocked: _recoveryBlocked, leaseExpired: _leaseExpired,
        leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId,
        nextRetryAt: _nextRetryAt, ...clean } = parsedState
      let next = { ...move(clean, 'READY', { reason: delayMs > 0 ? 'Retry scheduled' : 'Explicit requeue' }), maxAttempts }
      if (delayMs > 0) {
        next = move(next, 'RETRY_WAIT', { reason: 'Retry backoff' })
        next = { ...next, nextRetryAt: Date.now() + delayMs }
        this.db.prepare("UPDATE tasks SET state='retry_wait',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
          .run(JSON.stringify(next), project, id)
        this.event(project, 'task.retry_wait', { id, fromState: row.state, delayMs, retryAt: next.nextRetryAt }, {
          fromState: row.state.toUpperCase(), toState: 'RETRY_WAIT', actor: 'runtime', reason: 'Retry backoff',
        })
      } else {
        this.db.prepare("UPDATE tasks SET state='pending',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
          .run(JSON.stringify(next), project, id)
      }
      this.event(project, 'task.requeued', { id, fromState: row.state, delayed: delayMs > 0 }, {
        fromState: row.state.toUpperCase(), toState: 'READY', actor: 'runtime',
        reason: delayMs > 0 ? 'Retry scheduled' : 'Explicit requeue',
      })
      this.#reconcileDependencies(project)
      return next
    })
  }

  /** Host-authorized cancellation invalidates any outstanding lease. */
  cancel(project, id) {
    return this.transaction(() => {
      const row = this.db.prepare('SELECT state,task_state FROM tasks WHERE project_id=? AND id=?').get(project, id)
      if (!row) throw new Error('Unknown task')
      const moved = move(JSON.parse(row.task_state), 'CANCELLED')
      const { leaseExpiresAt: _leaseExpiresAt, currentRunId: _currentRunId, ...next } = moved
      this.db.prepare("UPDATE tasks SET state='cancelled',lease_token=NULL,lease_until=NULL,task_state=? WHERE project_id=? AND id=?")
        .run(JSON.stringify(next), project, id)
      this.event(project, 'task.cancelled', { id }, {
        fromState: row.state.toUpperCase(), toState: 'CANCELLED', actor: 'host', reason: 'Host-authorized cancellation',
      })
      this.#reconcileDependencies(project)
      return next
    })
  }

  #insertArtifact(project, digest, mediaType, bytes) {
    if (this.db.prepare('SELECT 1 FROM artifacts WHERE project_id=? AND hash=?').get(project, digest)) return
    let filePath = null
    if (this.artifactDirectory !== null) {
      mkdirSync(this.artifactDirectory, { recursive: true })
      const target = join(this.artifactDirectory, digest)
      let valid = false
      try { valid = hash(readFileSync(target)) === digest } catch { /* missing */ }
      if (!valid) {
        const temporary = target + '.' + randomUUID() + '.tmp'
        try {
          writeFileSync(temporary, bytes)
          renameSync(temporary, target)
        } catch (error) {
          try { unlinkSync(temporary) } catch { /* best-effort cleanup */ }
          throw error
        }
      }
      filePath = target
    }
    this.db.prepare('INSERT INTO artifacts(project_id,hash,media_type,content) VALUES(?,?,?,?)')
      .run(project, digest, mediaType, filePath === null ? bytes : Buffer.alloc(0))
    if (filePath !== null) {
      this.db.prepare('INSERT OR REPLACE INTO artifact_files(project_id,hash,path,size) VALUES(?,?,?,?)')
        .run(project, digest, filePath, bytes.length)
    }
  }

  putArtifact(project, content, mediaType = 'application/octet-stream', meta = {}) {
    requireText(mediaType, 'mediaType')
    const bytes = Buffer.from(content), digest = hash(bytes)
    return this.transaction(() => {
      this.#insertArtifact(project, digest, mediaType, bytes)
      this.event(project, 'artifact.registered', { hash: digest, size: bytes.length }, meta)
      return digest
    })
  }

  getArtifact(project, hashValue) {
    requireText(project, 'project')
    requireText(hashValue, 'hash')
    const row = this.db.prepare('SELECT hash,media_type,content FROM artifacts WHERE project_id=? AND hash=?')
      .get(project, hashValue)
    if (row === undefined) return null
    const file = this.db.prepare('SELECT path FROM artifact_files WHERE project_id=? AND hash=?').get(project, hashValue)
    let content
    if (file) {
      try { content = readFileSync(file.path) } catch {
        throw new Error('Artifact file is missing or unreadable: ' + hashValue)
      }
      if (hash(content) !== row.hash) throw new Error('Artifact file content hash mismatch: ' + hashValue)
    } else {
      content = Buffer.from(row.content)
    }
    return { hash: row.hash, mediaType: row.media_type, content }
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

  checkpoint(project, meta = {}) {
    return this.transaction(() => {
      if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      const createdAt = Date.now()
      const id = randomUUID()
      // Record the checkpoint event before snapshotting so a freshly created
      // checkpoint is immediately current and never stale against its own event.
      this.event(project, 'checkpoint.created', { id }, meta)
      const eventSeq = this.db.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE project_id=?').get(project).seq
      const snapshot = {
        dbVersion: DB_VERSION,
        revision: eventSeq,
        createdAt,
        tasks: this.db.prepare('SELECT id,title,state,attempts,task_state FROM tasks WHERE project_id=? ORDER BY rowid').all(project)
          .map(({ task_state, ...task }) => ({ ...task, taskState: JSON.parse(task_state) })),
        dependencies: this.db.prepare(`SELECT d.* FROM dependencies d JOIN tasks t ON t.id=d.task_id
          WHERE t.project_id=? ORDER BY d.task_id,d.dependency_id`).all(project),
        artifacts: this.db.prepare('SELECT hash,media_type FROM artifacts WHERE project_id=? ORDER BY hash').all(project),
        evidence: this.db.prepare(`SELECT id,artifact_hash,
          json_extract(record,'$.evidence.revision') AS revision,
          json_extract(record,'$.evidence.status') AS status,
          json_extract(record,'$.evidence.expires_at') AS expires_at
          FROM evidence WHERE project_id=? ORDER BY id`).all(project)
          .map((row) => ({
            id: row.id, revision: row.revision ?? 1, artifactHash: row.artifact_hash,
            status: row.status, ...(row.expires_at ? { expiresAt: row.expires_at } : {}),
          })),
        verifications: this.db.prepare('SELECT id FROM evidence_verifications WHERE project_id=? ORDER BY id').all(project),
        workflows: this.db.prepare(`SELECT json_extract(payload,'$.workflowId') AS workflowId,
          json_extract(payload,'$.planId') AS planId,
          json_extract(payload,'$.revision') AS revision,
          json_extract(payload,'$.correlationId') AS correlationId
          FROM events WHERE project_id=? AND type='workflow.created' ORDER BY seq`).all(project)
          .map((row) => ({
            workflowId: row.workflowId, planId: row.planId, revision: row.revision ?? 1,
            ...(row.correlationId ? { correlationId: row.correlationId } : {}),
          })),
        ...(typeof meta.correlationId === 'string' ? { correlationId: meta.correlationId } : {}),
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
    if (snapshot.dbVersion !== undefined && snapshot.dbVersion !== DB_VERSION) {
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

  /**
   * Restore consistency from a current checkpoint only. A stale checkpoint is
   * rejected rather than overwriting newer task results; running tasks keep
   * their live lease and are never rewritten. Missing artifact/evidence
   * content is reported as an explicit restore failure.
   */
  restoreCheckpoint(project, id, { dryRun = false, correlationId, workflowId } = {}) {
    return this.transaction(() => {
      const checkpoint = this.verifyCheckpoint(project, id)
      const snapshot = checkpoint.snapshot
      if (!Array.isArray(snapshot.tasks) || !Array.isArray(snapshot.dependencies) ||
          !Array.isArray(snapshot.artifacts) || !Array.isArray(snapshot.evidence) ||
          !Array.isArray(snapshot.verifications)) {
        throw new Error('Checkpoint snapshot is incomplete')
      }
      for (const artifact of snapshot.artifacts) {
        if (!this.db.prepare('SELECT 1 FROM artifacts WHERE project_id=? AND hash=?').get(project, artifact.hash)) {
          throw new Error('Checkpoint references a missing artifact: ' + artifact.hash)
        }
      }
      for (const entry of snapshot.evidence) {
        if (!this.db.prepare('SELECT 1 FROM evidence WHERE project_id=? AND id=?').get(project, entry.id)) {
          throw new Error('Checkpoint references missing evidence: ' + entry.id)
        }
      }
      for (const verification of snapshot.verifications) {
        if (!this.db.prepare('SELECT 1 FROM evidence_verifications WHERE project_id=? AND id=?').get(project, verification.id)) {
          throw new Error('Checkpoint references a missing verification: ' + verification.id)
        }
      }
      let restoredTasks = 0, skippedRunning = 0, restoredDependencies = 0
      if (!dryRun) {
        const current = new Map(this.db.prepare(`SELECT id,title,state,attempts,task_state FROM tasks
          WHERE project_id=?`).all(project).map((row) => [row.id, row]))
        const upsert = this.db.prepare(`INSERT INTO tasks(id,project_id,title,state,attempts,lease_token,lease_until,task_state)
          VALUES(?,?,?,?,?,NULL,NULL,?)
          ON CONFLICT(id) DO UPDATE SET title=excluded.title,state=excluded.state,attempts=excluded.attempts,
            lease_token=NULL,lease_until=NULL,task_state=excluded.task_state
          WHERE tasks.project_id=excluded.project_id`)
        for (const task of snapshot.tasks) {
          if (!task || typeof task.id !== 'string' || typeof task.taskState !== 'object') {
            throw new Error('Checkpoint task entry is invalid')
          }
          const row = current.get(task.id)
          if (task.state === 'running') {
            if (!row || row.state !== 'running') throw new Error('Checkpoint references a missing running task: ' + task.id)
            skippedRunning += 1
            continue
          }
          const same = row && row.title === task.title && row.state === task.state &&
            row.attempts === task.attempts && row.task_state === JSON.stringify(task.taskState)
          if (!same) {
            upsert.run(task.id, project, task.title, task.state, task.attempts, JSON.stringify(task.taskState))
            restoredTasks += 1
          }
        }
        const link = this.db.prepare(`INSERT OR IGNORE INTO dependencies(task_id,dependency_id)
          SELECT ?,? WHERE EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND id=?)
          AND EXISTS(SELECT 1 FROM tasks WHERE project_id=? AND id=?)`)
        for (const edge of snapshot.dependencies) {
          if (!edge || typeof edge.task_id !== 'string' || typeof edge.dependency_id !== 'string') {
            throw new Error('Checkpoint dependency entry is invalid')
          }
          const changed = link.run(edge.task_id, edge.dependency_id, project, edge.task_id, project, edge.dependency_id).changes
          restoredDependencies += changed
        }
        if (restoredTasks > 0 || restoredDependencies > 0) {
          this.event(project, 'checkpoint.restored', { id, restoredTasks, restoredDependencies, skippedRunning }, {
            actor: 'host', reason: 'Checkpoint consistency restore',
            ...(typeof correlationId === 'string' ? { correlationId } : {}),
            ...(typeof workflowId === 'string' ? { workflowId } : {}),
          })
        }
      }
      return {
        id, currentEventSeq: checkpoint.currentEventSeq, dryRun,
        restoredTasks, restoredDependencies, skippedRunning,
      }
    })
  }

  /** Most recent checkpoint for a project, if any. */
  latestCheckpoint(project) {
    const row = this.db.prepare(`SELECT id FROM checkpoints WHERE project_id=?
      ORDER BY created_at DESC, rowid DESC LIMIT 1`).get(project)
    return row ? this.loadCheckpoint(project, row.id) : null
  }

  close() { this.db.close() }
}
