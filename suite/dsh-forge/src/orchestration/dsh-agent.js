/**
 * Bridge to the public DSH Agent API. The host supplies scoped permissions and
 * a result collector. No model call is made until execute is invoked.
 */
export function createDshAgentExecutor({ agents, agentOptions, configureAgent, collectResult, verifyResult }) {
  if (typeof agents?.create !== 'function' || typeof configureAgent !== 'function' ||
      typeof collectResult !== 'function' || typeof verifyResult !== 'function') {
    throw new Error('DSH agent service, scoped configuration and result verification are required')
  }
  return {
    async execute(task, { signal } = {}) {
      if (signal?.aborted) throw new Error('Agent execution aborted')
      let handle, abort
      try {
        handle = await agents.create({
          agentOptions,
          signal,
          setup: (ctx, agent) => configureAgent(ctx, agent, task),
        })
        if (typeof handle?.agent?.followup !== 'function' || typeof handle.agent.whenIdle !== 'function' ||
            typeof handle.dispose !== 'function') throw new Error('Unsupported DSH agent handle')
        abort = () => { Promise.resolve(handle.agent.cancel({ kind: 'user' })).catch(() => {}) }
        signal?.addEventListener('abort', abort, { once: true })
        if (signal?.aborted) { abort(); throw new Error('Agent execution aborted') }
        await handle.agent.followup({
          content: [{ type: 'text', text: task.input === undefined ? task.title : task.title + '\n' + task.input }],
          source: { kind: 'dsh-forge' },
        })
        await handle.agent.whenIdle()
        if (signal?.aborted) throw new Error('Agent execution aborted')
        return await collectResult({ agent: handle.agent, task })
      } finally {
        if (abort) signal?.removeEventListener('abort', abort)
        if (handle?.dispose) await handle.dispose()
      }
    },
    verify: (output, task) => verifyResult(output, task),
  }
}
