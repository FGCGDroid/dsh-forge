import { DatabaseSync } from 'node:sqlite'

const validAmount = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000_000
const validKey = value => typeof value === 'string' && value.trim() !== '' && value.length <= 256
const failure = (message, code) => Object.assign(new Error(message), { code })

/** Durable per-project reservations in integer micro-units of a host-defined currency. */
export class ExecutionBudget {
  #db
  #limit
  #closed = false

  constructor(path, { limitMicros } = {}) {
    if (!validKey(path) || path === ':memory:' || !validAmount(limitMicros)) throw new Error('Invalid budget configuration')
    this.#limit = limitMicros
    this.#db = new DatabaseSync(path)
    this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
    this.#db.exec('CREATE TABLE IF NOT EXISTS budget_limits (scope TEXT PRIMARY KEY, limit_micros INTEGER NOT NULL);' +
      'CREATE TABLE IF NOT EXISTS budget_entries (scope TEXT NOT NULL, id TEXT NOT NULL, reserved INTEGER NOT NULL, ' +
      'actual INTEGER, PRIMARY KEY(scope,id));')
  }

  #transaction(work) {
    if (this.#closed) throw new Error('Budget closed')
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      try { this.#db.exec('ROLLBACK') } catch { /* transaction may already be closed */ }
      throw error
    }
  }

  reserve(scope, id, amount) {
    if (!validKey(scope) || !validKey(id) || !validAmount(amount)) throw new Error('Invalid budget reservation')
    return this.#transaction(() => {
      this.#db.prepare('INSERT OR IGNORE INTO budget_limits VALUES (?,?)').run(scope, this.#limit)
      const limit = this.#db.prepare('SELECT limit_micros FROM budget_limits WHERE scope=?').get(scope).limit_micros
      if (limit !== this.#limit) throw failure('Budget limit differs from persisted limit', 'BUDGET_LIMIT_MISMATCH')
      if (this.#db.prepare('SELECT 1 FROM budget_entries WHERE scope=? AND id=?').get(scope, id)) {
        throw failure('Budget reservation already exists', 'BUDGET_DUPLICATE')
      }
      const used = this.#db.prepare('SELECT COALESCE(SUM(COALESCE(actual,reserved)),0) AS used FROM budget_entries WHERE scope=?')
        .get(scope).used
      if (used + amount > limit) throw failure('Execution budget exceeded', 'BUDGET_EXCEEDED')
      this.#db.prepare('INSERT INTO budget_entries(scope,id,reserved) VALUES (?,?,?)').run(scope, id, amount)
      return { id, reserved: amount }
    })
  }

  /** Call only with final provider usage, including after an interrupted execution. */
  settle(scope, id, actual) {
    if (!validKey(scope) || !validKey(id) || !validAmount(actual)) throw new Error('Invalid budget settlement')
    return this.#transaction(() => {
      const entry = this.#db.prepare('SELECT reserved,actual FROM budget_entries WHERE scope=? AND id=?').get(scope, id)
      if (!entry) throw new Error('Budget reservation not found')
      if (entry.actual !== null && entry.actual !== actual) throw new Error('Budget reservation already settled differently')
      this.#db.prepare('UPDATE budget_entries SET actual=? WHERE scope=? AND id=?').run(actual, scope, id)
      return { reserved: entry.reserved, actual, overrun: actual > entry.reserved }
    })
  }

  snapshot(scope) {
    if (!validKey(scope) || this.#closed) throw new Error('Invalid budget scope')
    const entries = this.#db.prepare('SELECT id,reserved,actual FROM budget_entries WHERE scope=? ORDER BY id').all(scope)
    const spent = entries.reduce((sum, entry) => sum + (entry.actual ?? 0), 0)
    const held = entries.reduce((sum, entry) => sum + (entry.actual === null ? entry.reserved : 0), 0)
    const limit = this.#db.prepare('SELECT limit_micros FROM budget_limits WHERE scope=?').get(scope)?.limit_micros ?? this.#limit
    return { scope, limit, spent, held, available: Math.max(0, limit - spent - held), entries }
  }

  close() {
    if (this.#closed) return
    this.#closed = true
    this.#db.close()
  }
}
