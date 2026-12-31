import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const requireText = (value, name) => {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${name} must be a nonempty string`)
  return value
}

/** Local durable state. Each state change and its event commit together. */
export class ForgeStore {
  constructor(filename) {
    this.db = new DatabaseSync(filename)
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;')
    this.transaction(() => {
      const version = this.db.prepare('PRAGMA user_version').get().user_version
      if (version > 1) throw new Error(`Unsupported database version ${version}`)
      if (version === 1) return
      this.db.exec(`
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
      const insert = this.db.prepare("INSERT INTO tasks(id,project_id,title,state) VALUES(?,?,?,'pending')")
      for (const task of tasks) insert.run(task.id, project, task.title)
      const link = this.db.prepare('INSERT INTO dependencies(task_id,dependency_id) VALUES(?,?)')
      for (const [id, deps] of batch) for (const dep of deps) link.run(id, dep)
      this.event(project, 'tasks.added', tasks.map(t => t.id))
    })
  }

  /** Claim one ready task. An expired lease must be explicitly recovered. */
  claim(project, leaseMs = 60000) {
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || leaseMs > 86400000) throw new Error('Invalid lease duration')
    return this.transaction(() => {
      const task = this.db.prepare(`SELECT t.* FROM tasks t WHERE t.project_id=? AND t.state='pending'
        AND NOT EXISTS (SELECT 1 FROM dependencies d JOIN tasks p ON p.id=d.dependency_id
          WHERE d.task_id=t.id AND p.state!='succeeded') ORDER BY t.rowid LIMIT 1`).get(project)
      if (!task) return null
      const token = randomUUID(), until = Date.now() + leaseMs
      this.db.prepare("UPDATE tasks SET state='running',attempts=attempts+1,lease_token=?,lease_until=? WHERE id=?")
        .run(token, until, task.id)
      this.event(project, 'task.claimed', { id: task.id, attempt: task.attempts + 1 })
      return { id: task.id, title: task.title, token, until, attempt: task.attempts + 1 }
    })
  }

  finish(project, id, token, success, artifactHash = null) {
    if (typeof success !== 'boolean') throw new TypeError('success must be boolean')
    return this.transaction(() => {
      if (artifactHash !== null && !this.db.prepare('SELECT hash FROM artifacts WHERE project_id=? AND hash=?').get(project, artifactHash)) {
        throw new Error('Unknown artifact')
      }
      const state = success ? 'succeeded' : 'failed'
      const result = this.db.prepare(`UPDATE tasks SET state=?,lease_token=NULL,lease_until=NULL
        WHERE project_id=? AND id=? AND state='running' AND lease_token=? AND lease_until>?`)
        .run(state, project, id, token, Date.now())
      if (result.changes !== 1) throw new Error('Invalid or expired task lease')
      this.event(project, 'task.finished', { id, state, artifactHash })
    })
  }

  recoverExpired(project) {
    return this.transaction(() => {
      const expired = this.db.prepare("SELECT id FROM tasks WHERE project_id=? AND state='running' AND lease_until<=?")
        .all(project, Date.now()).map(t => t.id)
      const reset = this.db.prepare("UPDATE tasks SET state='pending',lease_token=NULL,lease_until=NULL WHERE id=?")
      for (const id of expired) reset.run(id)
      if (expired.length) this.event(project, 'tasks.recovered', { ids: expired })
      return expired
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

  checkpoint(project) {
    return this.transaction(() => {
      if (!this.db.prepare('SELECT id FROM projects WHERE id=?').get(project)) throw new Error('Unknown project')
      const snapshot = {
        tasks: this.db.prepare('SELECT id,title,state,attempts FROM tasks WHERE project_id=? ORDER BY rowid').all(project),
        dependencies: this.db.prepare(`SELECT d.* FROM dependencies d JOIN tasks t ON t.id=d.task_id
          WHERE t.project_id=? ORDER BY d.task_id,d.dependency_id`).all(project),
        artifacts: this.db.prepare('SELECT hash,media_type FROM artifacts WHERE project_id=? ORDER BY hash').all(project),
        eventSeq: this.db.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM events WHERE project_id=?').get(project).seq,
      }
      const id = randomUUID()
      this.db.prepare('INSERT INTO checkpoints VALUES(?,?,?,?,?)').run(id, project, 1, JSON.stringify(snapshot), Date.now())
      this.event(project, 'checkpoint.created', { id })
      return { id, schemaVersion: 1, snapshot }
    })
  }

  loadCheckpoint(project, id) {
    const row = this.db.prepare('SELECT schema_version,snapshot FROM checkpoints WHERE project_id=? AND id=?').get(project, id)
    if (!row) throw new Error('Unknown checkpoint')
    if (row.schema_version !== 1) throw new Error('Unsupported checkpoint version')
    return { id, schemaVersion: row.schema_version, snapshot: JSON.parse(row.snapshot) }
  }

  close() { this.db.close() }
}
