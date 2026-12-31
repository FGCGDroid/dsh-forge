import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ORCHESTRATION_TOOL_NAMES, apply } from '../../index.js'
import { ForgeStore } from '../../src/core/durable-store.js'

function mountPlugin(config = {}, services = {}) {
  const state = {
    provided: new Map(),
    tools: new Map(),
    listeners: [],
    cleanups: [],
    effects: 0,
  }
  const ctx = {
    provide(name, value) { state.provided.set(name, value) },
    tools: {
      register(definition) {
        if (state.tools.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`)
        state.tools.set(definition.name, definition)
        return () => { state.tools.delete(definition.name) }
      },
    },
    effect(fn) {
      state.effects += 1
      const dispose = fn()
      if (typeof dispose === 'function') state.cleanups.push(dispose)
      return dispose
    },
    on(event, handler) {
      const entry = { event, handler }
      state.listeners.push(entry)
      return () => {
        const index = state.listeners.indexOf(entry)
        if (index !== -1) state.listeners.splice(index, 1)
      }
    },
    get(name) { return services[name] },
    logger: { info() {} },
  }
  apply(ctx, config)
  return {
    ctx,
    state,
    tools: state.tools,
    service: state.provided.get('dshForge'),
    async cleanup() {
      for (const dispose of state.cleanups.splice(0).reverse()) {
        try { await dispose() } catch { /* ignore test cleanup errors */ }
      }
    },
  }
}

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'forge-p0b-'))
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('模拟 DSH 插件加载：注册 7 个工具、只初始化一个 dshForge 服务、加载时不打开数据库也不执行任务', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath })
  try {
    assert.equal(mounted.state.effects, 1)
    assert.equal(mounted.state.provided.size, 1)
    assert.ok(mounted.service)
    assert.deepEqual([...mounted.tools.keys()], ['forge', ...ORCHESTRATION_TOOL_NAMES])
    assert.equal(existsSync(dbPath), false, '插件加载阶段不应创建或打开数据库')
    assert.equal(mounted.state.listeners.length, 1)
    assert.equal(mounted.state.listeners[0].event, 'tools/pre-execute')
    const decision = await mounted.state.listeners[0].handler({ name: 'forge_approve' }, () => Promise.resolve({ kind: 'allow' }))
    assert.equal(decision.kind, 'ask')
    const other = await mounted.state.listeners[0].handler({ name: 'another_tool' }, () => Promise.resolve({ kind: 'allow' }))
    assert.deepEqual(other, { kind: 'allow' })
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('DSH 工具入口：forge_plan 写入真实 SQLite，forge_run 由注册 Adapter 执行，forge_status 读取同一 workflowId', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' })
  try {
    const executed = []
    const adapter = {
      async execute(task) {
        executed.push(task.id)
        await delay(2)
        return { taskId: task.id }
      },
      verify(output, task) {
        return output?.taskId === task.id
      },
    }
    assert.deepEqual(mounted.service.registerAdapter('test', adapter), { ok: true, name: 'test' })

    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'P0-B host runtime wiring',
      mode: 'hybrid',
      constraints: ['bounded scope'],
      acceptance: ['workflow verifies'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    assert.equal(plan.workflowId, plan.planId)
    assert.equal(plan.status, 'planned')
    assert.match(plan.planHash, /^[0-9a-f]{64}$/)
    assert.equal(plan.taskCount, 9)
    assert.equal(plan.tasks.find((task) => task.stage === 'review').role, 'reviewer')

    // 真实 SQLite 检查：计划、任务、工作流元数据均已持久化。
    let reader = new ForgeStore(dbPath)
    try {
      const rows = reader.db.prepare('SELECT id,state FROM tasks WHERE project_id=?').all(plan.projectId)
      assert.equal(rows.length, plan.taskCount)
      const workflow = reader.getWorkflow(plan.workflowId)
      assert.equal(workflow.projectId, plan.projectId)
      assert.equal(workflow.planId, plan.planId)
      assert.equal(workflow.planHash, plan.planHash)
      assert.equal(reader.getProject(plan.projectId).id, plan.projectId)
      assert.ok(reader.getArtifact(plan.projectId, plan.planHash))
    } finally {
      reader.close()
    }

    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    assert.equal(approved.approvedCount, plan.taskCount)
    assert.equal(JSON.stringify(approved).includes('digest'), false, '审批令牌不得回传给模型')

    const started = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })
    assert.equal(started.ok, true, JSON.stringify(started))
    assert.equal(started.workflowId, plan.workflowId)
    assert.equal(started.planId, plan.planId)
    assert.equal(started.status, 'running')
    assert.equal(started.started, true)

    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.ok, true, JSON.stringify(final))
    assert.equal(final.status, 'completed', JSON.stringify(final))
    assert.equal(final.counts.SUCCEEDED, plan.taskCount)
    assert.ok(final.tasks.every((task) => task.state === 'SUCCEEDED'))
    assert.deepEqual(executed, plan.tasks.map((task) => task.id), '执行顺序必须遵守 DAG 拓扑顺序')

    const status = await mounted.tools.get('forge_status').execute({ workflowId: plan.workflowId })
    assert.equal(status.ok, true, JSON.stringify(status))
    assert.equal(status.workflowId, plan.workflowId)
    assert.equal(status.planId, plan.planId)
    assert.equal(status.status, 'completed')
    assert.equal(status.counts.SUCCEEDED, plan.taskCount)
    const statusAlias = await mounted.tools.get('forge_status').execute({ planId: plan.planId })
    assert.equal(statusAlias.ok, true)

    const report = await mounted.tools.get('forge_report').execute({ workflowId: plan.workflowId, format: 'markdown' })
    assert.equal(report.ok, true, JSON.stringify(report))
    assert.match(report.rendered, /completed/)
    assert.equal(report.report.tasks.length, plan.taskCount)

    const missing = await mounted.tools.get('forge_status').execute({ workflowId: 'missing-workflow' })
    assert.equal(missing.ok, false)
    assert.equal(missing.error_code, 'WORKFLOW_NOT_FOUND')

    const invalid = await mounted.tools.get('forge_plan').execute({ mode: 'hybrid', acceptance: ['x'] })
    assert.equal(invalid.ok, false)
    assert.equal(invalid.error_code, 'INVALID_ARGUMENTS')
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('forge_run 在缺少审批时不执行 Adapter，并把真实失败状态反映到 forge_status', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 2000, selectAdapter: () => 'test' })
  try {
    let executed = 0
    mounted.service.registerAdapter('test', {
      async execute() { executed += 1; return { ok: true } },
      verify: () => true,
    })
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'no approval path', mode: 'rea', acceptance: ['denied without approval'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const run = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })
    assert.equal(run.ok, true)
    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.ok, true, JSON.stringify(final))
    assert.equal(executed, 0, '没有 adapter.execute 审批时不得执行')
    assert.equal(final.status, 'failed')
    assert.ok(final.counts.FAILED >= 1)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('forge_cancel 触发真实 AbortSignal，返回 cancel_requested 且最终任务状态与 Runtime 一致', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 60000, selectAdapter: () => 'slow' })
  try {
    let startedResolve
    const started = new Promise((resolve) => { startedResolve = resolve })
    let cancelReceived = false
    let executed = 0
    mounted.service.registerAdapter('slow', {
      execute(task, { signal }) {
        executed += 1
        startedResolve(task)
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            cancelReceived = true
            reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'))
          }, { once: true })
        })
      },
      verify: () => true,
    })
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'cancellation test', mode: 'hybrid', acceptance: ['cancel is honest'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    const run = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })
    assert.equal(run.ok, true, JSON.stringify(run))
    const firstTask = await Promise.race([
      started,
      delay(2000).then(() => { throw new Error('adapter did not start') }),
    ])

    const cancel = await mounted.tools.get('forge_cancel').execute({ workflowId: plan.workflowId })
    assert.equal(cancel.ok, true, JSON.stringify(cancel))
    assert.equal(cancel.status, 'cancel_requested')
    assert.equal(cancel.cancelRequested, true)
    assert.equal(cancel.requested, true)
    assert.equal(cancel.terminated, false, '取消未确认前不得声称已终止')

    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(cancelReceived, true, 'Adapter 必须收到 AbortSignal')
    assert.equal(executed, 1)
    assert.equal(final.ok, true, JSON.stringify(final))
    assert.equal(final.cancelRequested, true)
    assert.equal(final.status, 'paused', JSON.stringify(final))
    assert.equal(final.counts.PAUSED, 1)
    assert.equal(final.counts.READY, plan.taskCount - 1)
    assert.equal(final.counts.SUCCEEDED, 0)
    assert.equal(final.tasks.find((task) => task.id === firstTask.id).state, 'PAUSED')
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('默认 DSH 原生调度：自动使用 dsh-native，在当前父 Agent 下启动托管子智能体并完成工作流', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const starts = []
  const subagents = {
    getProvider(name) {
      return name === 'spawn' ? { name } : undefined
    },
    async startActivation(spec) {
      starts.push(spec)
      let disposed = 0
      return {
        childId: `native-child-${starts.length}`,
        name: `native-agent-${starts.length}`,
        async dispose() { disposed += 1 },
        result: Promise.resolve({
          stopReason: 'completed',
          output: [{ type: 'text', text: `native task result ${starts.length}` }],
        }),
      }
    },
  }
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000 }, { subagents })
  try {
    const parent = { id: 'live-parent-agent' }
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'DSH native scheduling', mode: 'rea', acceptance: ['all tasks execute inside DSH'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    assert.ok(approved.approved.every((item) => item.adapterName === 'dsh-native'), JSON.stringify(approved))

    const run = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId }, { agent: parent })
    assert.equal(run.ok, true, JSON.stringify(run))
    assert.equal(run.started, true)
    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.ok, true, JSON.stringify(final))
    assert.equal(final.status, 'completed', JSON.stringify(final))
    assert.equal(final.counts.SUCCEEDED, plan.taskCount)
    assert.equal(starts.length, plan.taskCount)
    assert.ok(starts.every((spec) => spec.parent === parent), '每个子任务都必须挂在当前 DSH Agent 下')
    assert.ok(starts.every((spec) => spec.provider === 'spawn'))
    assert.ok(starts.every((spec) => spec.delivery === 'caller'))
    assert.deepEqual(starts.map((spec) => spec.label), plan.tasks.map((task) => `forge:${task.stage}`))
    assert.match(starts[0].prompt[0].text, /Stage: triage/)
    assert.match(starts[0].prompt[0].text, /DSH native scheduling/)
    assert.match(starts[1].prompt[0].text, /Dependency result from /)
    assert.match(starts[1].prompt[0].text, /native task result 1/)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('DSH 原生调度：forge_run 无调用 Agent 时拒绝启动，不伪造执行', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  let starts = 0
  const subagents = {
    getProvider(name) { return name === 'spawn' ? { name } : undefined },
    async startActivation() { starts += 1; throw new Error('must not be called') },
  }
  const mounted = mountPlugin({ dbPath }, { subagents })
  try {
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'no caller agent', mode: 'rea', acceptance: ['reject without agent'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    const run = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })
    assert.equal(run.ok, false)
    assert.equal(run.error_code, 'DSH_AGENT_REQUIRED')
    assert.equal(starts, 0)
    const status = await mounted.service.status({ workflowId: plan.workflowId })
    assert.equal(status.ok, true, JSON.stringify(status))
    assert.equal(status.status, 'planned')
    assert.equal(status.counts.SUCCEEDED, 0)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('外部 Adapter 兼容：按 role 注册的 Adapter 优先，其余任务回落到 dsh-native', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const starts = []
  const subagents = {
    getProvider(name) { return name === 'spawn' ? { name } : undefined },
    async startActivation(spec) {
      starts.push(spec)
      return {
        childId: `native-child-${starts.length}`,
        name: `native-agent-${starts.length}`,
        async dispose() {},
        result: Promise.resolve({ stopReason: 'completed', output: [{ type: 'text', text: 'native result' }] }),
      }
    },
  }
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000 }, { subagents })
  try {
    let externalExecuted = 0
    const registered = mounted.service.registerAdapter('research', {
      async execute(task) { externalExecuted += 1; return { externalTask: task.id } },
      verify: (output, task) => output?.externalTask === task.id,
    })
    assert.equal(registered.ok, true, JSON.stringify(registered))
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'external adapter override', mode: 'rea', acceptance: ['role-specific adapter wins'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    const byTask = new Map(approved.approved.map((item) => [item.taskId, item.adapterName]))
    const triage = plan.tasks.find((task) => task.stage === 'triage')
    assert.equal(byTask.get(triage.id), 'research')
    assert.equal(approved.approved.filter((item) => item.adapterName === 'dsh-native').length, plan.taskCount - 1)

    const run = await mounted.tools.get('forge_run').execute(
      { workflowId: plan.workflowId },
      { agent: { id: 'parent-for-mixed-run' } },
    )
    assert.equal(run.ok, true, JSON.stringify(run))
    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.status, 'completed', JSON.stringify(final))
    assert.equal(externalExecuted, 1)
    assert.equal(starts.length, plan.taskCount - 1)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('插件 shutdown 停止领取新任务并关闭服务；重新加载后可读取同一数据库中的旧工作流状态', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const first = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 60000, selectAdapter: () => 'slow' })
  let workflowId
  try {
    let startedResolve
    const started = new Promise((resolve) => { startedResolve = resolve })
    let executed = 0
    first.service.registerAdapter('slow', {
      execute(task, { signal }) {
        executed += 1
        startedResolve(task)
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      },
      verify: () => true,
    })
    const plan = await first.tools.get('forge_plan').execute({
      goal: 'shutdown and reload', mode: 'rea', acceptance: ['persisted state survives reload'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    workflowId = plan.workflowId
    const approved = await first.tools.get('forge_approve').execute({ workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    const run = await first.tools.get('forge_run').execute({ workflowId })
    assert.equal(run.ok, true, JSON.stringify(run))
    await Promise.race([started, delay(2000).then(() => { throw new Error('adapter did not start') })])

    const capturedTools = new Map(first.tools)
    await first.cleanup()
    assert.equal(executed, 1, 'shutdown 后不得继续领取新任务')
    const closedPlan = await capturedTools.get('forge_plan').execute({
      goal: 'after shutdown', mode: 'rea', acceptance: ['must be rejected'],
    })
    assert.equal(closedPlan.ok, false)
    assert.equal(closedPlan.error_code, 'SERVICE_CLOSED')
    const closedRun = await capturedTools.get('forge_run').execute({ workflowId })
    assert.equal(closedRun.ok, false)
    assert.equal(closedRun.error_code, 'SERVICE_CLOSED')
    await delay(30)
    assert.equal(executed, 1)

    const second = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 2000 })
    try {
      const status = await second.tools.get('forge_status').execute({ workflowId })
      assert.equal(status.ok, true, JSON.stringify(status))
      assert.equal(status.workflowId, workflowId)
      assert.equal(status.mode, 'rea')
      assert.equal(status.status, 'paused', JSON.stringify(status))
      assert.equal(status.counts.PAUSED, 1)
      assert.equal(status.counts.READY, plan.taskCount - 1)
      assert.equal(status.tasks.length, plan.taskCount)
    } finally {
      await second.cleanup()
    }
  } finally {
    await first.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})
