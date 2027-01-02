import { readFile, writeFile } from 'node:fs/promises'
import { ProcessWorkspaceLocks } from '../../src/security/process-locks.js'

const [database, counter] = process.argv.slice(2)
const locks = new ProcessWorkspaceLocks(database, { leaseMs: 5000, pollMs: 10 })
try {
  for (let i = 0; i < 20; i++) {
    const lease = await locks.acquire('counter')
    try {
      const value = Number(await readFile(counter, 'utf8'))
      lease.signal.throwIfAborted()
      await writeFile(counter, String(value + 1))
    } finally { lease.release() }
  }
} finally { locks.close() }
