import { DatabaseSync } from 'node:sqlite'

const validAmount = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000_000
const validKey = value => typeof value === 'string' && value.trim() !== '' && value.length <= 256
const validUnit = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9._-]{0,31}$/.test(value)
const failure = (message, code) => Object.assign(new Error(message), { code })

/** Durable per-project reservations in integer micro-units of a host-defined currency. */
export class ExecutionBudget {
  #db
  #limit
  #unit
  #closed = false

  constructor(path, { limitMicros, unit = 'unspecified' } = {}) {
    if (!validKey(path) || path === ':memory:' || !validAmount(limitMicros) || !validUnit(unit)) throw new Error('Invalid budget configuration')
    this.#limit = limitMicros
    this.#unit = unit
    this.#db = new DatabaseSync(path)
    this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;')
    this.#db.exec('CREATE TABLE IF NOT EXISTS budget_limits (scope TEXT PRIMARY KEY, limit_micros INTEGER NOT NULL, unit TEXT NOT NULL DEFAULT \'unspecified\');' +
      'CREATE TABLE IF NOT EXISTS budget_entries (scope TEXT NOT NULL, id TEXT NOT NULL, reserved INTEGER NOT NULL, ' +
      'actual INTEGER, PRIMARY KEY(scope,id));')
    this.#transaction(() => {
      const columns = table => new Set(this.#db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name))
      if (!columns('budget_limits').has('unit')) this.#db.exec("ALTER TABLE budget_limits ADD COLUMN unit TEXT NOT NULL DEFAULT 'unspecified'")
      const entries = columns('budget_entries')
      if (!entries.has('usage_source')) this.#db.exec('ALTER TABLE budget_entries ADD COLUMN usage_source TEXT')
      if (!entries.has('usage_receipt')) this.#db.exec('ALTER TABLE budget_entries ADD COLUMN usage_receipt TEXT')
      this.#db.exec('CREATE UNIQUE INDEX IF NOT EXISTS budget_usage_receipt ON budget_entries(usage_source,usage_receipt) WHERE usage_receipt IS NOT NULL')
    })
  }

  get unit() { return this.#unit }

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
      this.#db.prepare('INSERT OR IGNORE INTO budget_limits(scope,limit_micros,unit) VALUES (?,?,?)').run(scope, this.#limit, this.#unit)
      const record = this.#db.prepare('SELECT limit_micros,unit FROM budget_limits WHERE scope=?').get(scope)
      if (record.unit !== this.#unit) throw failure('Budget unit differs from persisted unit', 'BUDGET_UNIT_MISMATCH')
      const limit = record.limit_micros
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

  /** Record a receipt already verified by the trusted host. */
  settleUsage(scope, id, usage) {
    if (!usage || !validAmount(usage.amountMicros) || usage.unit !== this.#unit || this.#unit === 'unspecified' ||
        !validKey(usage.source) || !validKey(usage.receiptId) || !validKey(scope) || !validKey(id)) {
      throw failure('Invalid or mismatched usage receipt', 'BUDGET_USAGE_INVALID')
    }
    return this.#transaction(() => {
      const entry = this.#db.prepare('SELECT reserved,actual,usage_source,usage_receipt FROM budget_entries WHERE scope=? AND id=?').get(scope, id)
      const limit = this.#db.prepare('SELECT unit FROM budget_limits WHERE scope=?').get(scope)
      if (!entry || limit?.unit !== this.#unit) throw failure('Budget reservation or unit mismatch', 'BUDGET_USAGE_INVALID')
      if (entry.actual !== null && (entry.actual !== usage.amountMicros || entry.usage_source !== usage.source ||
          entry.usage_receipt !== usage.receiptId)) throw failure('Budget reservation already settled differently', 'BUDGET_USAGE_INVALID')
      try {
        this.#db.prepare('UPDATE budget_entries SET actual=?,usage_source=?,usage_receipt=? WHERE scope=? AND id=?')
          .run(usage.amountMicros, usage.source, usage.receiptId, scope, id)
      } catch (error) {
        if (error.errcode === 2067) throw failure('Usage receipt already recorded', 'BUDGET_USAGE_INVALID')
        throw error
      }
      return { reserved: entry.reserved, actual: usage.amountMicros, overrun: usage.amountMicros > entry.reserved }
    })
  }

  /** Call only with final provider usage, including after an interrupted execution. */
  settle(scope, id, actual) {
    if (!validKey(scope) || !validKey(id) || !validAmount(actual)) throw new Error('Invalid budget settlement')
    return this.#transaction(() => {
      const entry = this.#db.prepare('SELECT reserved,actual FROM budget_entries WHERE scope=? AND id=?').get(scope, id)
      const limit = this.#db.prepare('SELECT unit FROM budget_limits WHERE scope=?').get(scope)
      if (limit?.unit !== this.#unit) throw failure('Budget unit differs from persisted unit', 'BUDGET_UNIT_MISMATCH')
      if (!entry) throw new Error('Budget reservation not found')
      if (entry.actual !== null && entry.actual !== actual) throw new Error('Budget reservation already settled differently')
      this.#db.prepare('UPDATE budget_entries SET actual=? WHERE scope=? AND id=?').run(actual, scope, id)
      return { reserved: entry.reserved, actual, overrun: actual > entry.reserved }
    })
  }

  snapshot(scope) {
    if (!validKey(scope) || this.#closed) throw new Error('Invalid budget scope')
    const entries = this.#db.prepare('SELECT id,reserved,actual,usage_source,usage_receipt FROM budget_entries WHERE scope=? ORDER BY id').all(scope)
    const spent = entries.reduce((sum, entry) => sum + (entry.actual ?? 0), 0)
    const held = entries.reduce((sum, entry) => sum + (entry.actual === null ? entry.reserved : 0), 0)
    const record = this.#db.prepare('SELECT limit_micros,unit FROM budget_limits WHERE scope=?').get(scope)
    const limit = record?.limit_micros ?? this.#limit
    return { scope, unit: record?.unit ?? this.#unit, limit, spent, held, available: Math.max(0, limit - spent - held), entries }
  }

  close() {
    if (this.#closed) return
    this.#closed = true
    this.#db.close()
  }
}
