import { AdapterRegistry, runReadyTasks } from './runtime.js'
import { createDshAgentExecutor } from './dsh-agent.js'

/** Run a submitted plan using independently scoped DSH agents. */
export async function runDshPlan({ store, project, plan, agents, agentOptions, configureAgent,
  collectResult, verifyResult, prepareInput, authorize, concurrency = 2, timeoutMs, signal,
  maxExecutions, maxAttempts, shouldRetry }) {
  if (!plan || !Array.isArray(plan.tasks)) throw new Error('A submitted plan is required')
  if (typeof configureAgent !== 'function' || typeof collectResult !== 'function' || typeof verifyResult !== 'function' ||
      typeof prepareInput !== 'function') {
    throw new Error('Scoped configuration, input preparation and result verification are required')
  }
  const tasks = new Map(plan.tasks.map(task => [task.id, task]))
  const registry = new AdapterRegistry()
  for (const role of new Set(plan.tasks.map(t => t.role))) {
    const executor = createDshAgentExecutor({ agents, agentOptions,
      configureAgent: (ctx, agent, task) => configureAgent(ctx, agent, { ...task, role }),
      collectResult: ({ agent, task }) => collectResult({ agent, task: { ...task, role } }),
      verifyResult: (output, task) => verifyResult(output, { ...task, role }),
    })
    registry.register(role, {
      async execute(task, options) {
        const dependencies = store.getDependencyResults(project, task.id)
        // Only the trusted host decides which dependency data may cross an engine boundary.
        const input = await prepareInput({ task: { ...task, role }, dependencies, signal: options.signal })
        if (input !== undefined && (typeof input !== 'string' || Buffer.byteLength(input) > 1024 * 1024)) {
          throw new Error('Prepared input must be a string of at most 1 MiB')
        }
        return executor.execute({ ...task, ...(input === undefined ? {} : { input }) }, options)
      },
      verify: executor.verify,
    })
  }
  return runReadyTasks({ store, project, registry, authorize, concurrency, timeoutMs, signal,
    maxExecutions, maxAttempts, shouldRetry, taskIds: [...tasks.keys()],
    selectAdapter(task) {
      const planned = tasks.get(task.id)
      if (!planned || planned.title !== task.title) throw new Error('Task does not match the plan')
      return planned.role
    } })
}
