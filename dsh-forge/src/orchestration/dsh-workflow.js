import { AdapterRegistry, runReadyTasks } from './runtime.js'
import { createDshAgentExecutor } from './dsh-agent.js'

/** Run a submitted plan using independently scoped DSH agents. */
export async function runDshPlan({ store, project, plan, agents, agentOptions, configureAgent,
  collectResult, verifyResult, authorize, concurrency = 2, timeoutMs, signal }) {
  if (!plan || !Array.isArray(plan.tasks)) throw new Error('A submitted plan is required')
  if (typeof configureAgent !== 'function' || typeof collectResult !== 'function' || typeof verifyResult !== 'function') {
    throw new Error('Scoped configuration and result verification are required')
  }
  const tasks = new Map(plan.tasks.map(task => [task.id, task]))
  const registry = new AdapterRegistry()
  for (const role of new Set(plan.tasks.map(t => t.role))) {
    const executor = createDshAgentExecutor({ agents, agentOptions,
      configureAgent: (ctx, agent, task) => configureAgent(ctx, agent, { ...task, role }),
      collectResult: ({ agent, task }) => collectResult({ agent, task: { ...task, role } }),
      verifyResult: (output, task) => verifyResult(output, { ...task, role }),
    })
    registry.register(role, executor)
  }
  return runReadyTasks({ store, project, registry, authorize, concurrency, timeoutMs, signal, taskIds: [...tasks.keys()],
    selectAdapter(task) {
      const planned = tasks.get(task.id)
      if (!planned || planned.title !== task.title) throw new Error('Task does not match the plan')
      return planned.role
    } })
}
