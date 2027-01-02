import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { renameSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const SQL_NOW = "CAST(unixepoch('subsec') * 1000 AS INTEGER)"

/** Cooperative cross-process leases on a shared local SQLite file. */
export class ProcessWorkspaceLocks {
  #db
  #leases = new Set()
  #closed = false
  #leaseMs
  #pollMs

  constructor(path, { leaseMs = 30000, pollMs = 100 } = {}) {
    if (typeof path !== 'string' || !path.trim() || path === ':memory:' ||
        !Number.isSafeInteger(leaseMs) || leaseMs < 300 || leaseMs > 3600000 ||
        !Number.isSafeInteger(pollMs) || pollMs < 10 || pollMs > leaseMs) throw new Error('Invalid lock configuration')
    this.#leaseMs = leaseMs
    this.#pollMs = pollMs
    this.#db = new DatabaseSync(path)
    this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
    this.#db.exec('CREATE TABLE IF NOT EXISTS workspace_locks (' +
      'key TEXT PRIMARY KEY, owner TEXT, fence INTEGER NOT NULL, expires INTEGER NOT NULL)')
    this.#db.exec('PRAGMA busy_timeout=1000;')
  }

  async acquire(key, { signal } = {}) {
    if (typeof key !== 'string' || !key.trim() || this.#closed) throw new Error('Invalid workspace lock')
    const owner = randomUUID()
    while (!this.#closed) {
      signal?.throwIfAborted()
      let row
      try {
        row = this.#db.prepare(`INSERT INTO workspace_locks(key,owner,fence,expires) VALUES(?,?,1,${SQL_NOW}+?) ` +
          'ON CONFLICT(key) DO UPDATE SET owner=excluded.owner, fence=workspace_locks.fence+1, expires=excluded.expires ' +
          `WHERE workspace_locks.expires<=${SQL_NOW} RETURNING fence`).get(key, owner, this.#leaseMs)
      } catch (error) {
        if (error.errcode !== 5 && error.errcode !== 6) throw error
      }
      if (row) return this.#lease(key, owner, row.fence)
      await delay(this.#pollMs, undefined, { signal })
    }
    throw new Error('Workspace locks closed')
  }

  #lease(key, owner, fence) {
    const controller = new AbortController()
    let released = false
    const lose = () => {
      clearInterval(timer)
      if (!controller.signal.aborted) controller.abort(new Error('Workspace lock lease lost'))
    }
    const timer = setInterval(() => {
      try {
        const result = this.#db.prepare(`UPDATE workspace_locks SET expires=${SQL_NOW}+? ` +
          `WHERE key=? AND owner=? AND fence=? AND expires>${SQL_NOW}`).run(this.#leaseMs, key, owner, fence)
        if (result.changes !== 1) lose()
      } catch { lose() }
    }, Math.floor(this.#leaseMs / 3))
    timer.unref()
    const lease = {
      key, fence, signal: controller.signal,
      get released() { return released },
      // Serialize the final rename with lease acquisition on the same database.
      // No asynchronous work may occur while the SQLite write lock is held.
      publishFile: (temporary, target) => {
        const rejected = () => Object.assign(new Error('Workspace fence rejected'), { code: 'WORKSPACE_FENCE_REJECTED' })
        if (released || controller.signal.aborted || this.#closed) throw rejected()
        this.#db.exec('BEGIN IMMEDIATE')
        try {
          const row = this.#db.prepare('SELECT 1 FROM workspace_locks WHERE key=? AND owner=? AND fence=? AND expires>?')
            .get(key, owner, fence, Date.now())
          if (!row) throw rejected()
          renameSync(temporary, target)
          this.#db.exec('COMMIT')
        } catch (error) {
          try { this.#db.exec('ROLLBACK') } catch { /* transaction may already be closed */ }
          throw error
        }
      },
      release: () => {
        if (released) return false
        released = true
        clearInterval(timer)
        this.#leases.delete(lease)
        try {
          this.#db.prepare('UPDATE workspace_locks SET owner=NULL,expires=0 WHERE key=? AND owner=? AND fence=?')
            .run(key, owner, fence)
          return true
        } catch {
          lose()
          return false
        }
      },
      invalidate: lose,
    }
    this.#leases.add(lease)
    return lease
  }

  snapshot() {
    if (this.#closed) return { locked: [], waiting: null, scope: 'shared-sqlite' }
    const rows = this.#db.prepare('SELECT key FROM workspace_locks WHERE expires>? ORDER BY key').all(Date.now())
    return { locked: rows.map(row => row.key), waiting: null, scope: 'shared-sqlite' }
  }

  close() {
    if (this.#closed) return
    for (const lease of [...this.#leases]) {
      lease.invalidate()
      lease.release()
    }
    this.#closed = true
    this.#db.close()
  }
}
