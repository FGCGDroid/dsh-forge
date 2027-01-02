import { ProcessWorkspaceLocks } from '../../src/security/process-locks.js'

const locks = new ProcessWorkspaceLocks(process.argv[2], { leaseMs: 600, pollMs: 20 })
const lease = await locks.acquire('project')
process.send({ fence: lease.fence })
process.on('message', message => {
  if (message === 'release') {
    lease.release()
    locks.close()
    process.disconnect()
  }
})
