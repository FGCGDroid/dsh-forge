import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { AUX_TOOL_NAMES, ORCHESTRATION_TOOL_NAMES, apply } from '../../index.js'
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
  apply(ctx, { ...config, builtinCraftTools: config.builtinCraftTools ?? false })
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

test('模拟 DSH 插件加载：注册 8 个工具、只初始化一个 dshForge 服务、加载时不打开数据库也不执行任务', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath })
  try {
    assert.equal(mounted.state.effects, 1)
    assert.equal(mounted.state.provided.size, 1)
    assert.ok(mounted.service)
    assert.deepEqual([...mounted.tools.keys()], ['forge', ...ORCHESTRATION_TOOL_NAMES, ...AUX_TOOL_NAMES])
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
    const executions = []
    const adapter = {
      async execute(task, options) {
        executed.push(task.id)
        executions.push(options.execution)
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
    assert.match(plan.correlationId, /^[0-9a-f-]{36}$/)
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
      assert.equal(workflow.correlationId, plan.correlationId)
      assert.equal(reader.getProject(plan.projectId).id, plan.projectId)
      assert.ok(reader.getArtifact(plan.projectId, plan.planHash))
      assert.ok(reader.db.prepare('SELECT COUNT(*) AS count FROM checkpoints WHERE project_id=?')
        .get(plan.projectId).count >= 1, 'plan creation persists a current checkpoint')
    } finally {
      reader.close()
    }

    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    assert.equal(approved.approvedCount, plan.taskCount)
    assert.equal(approved.correlationId, plan.correlationId)
    assert.equal(JSON.stringify(approved).includes('digest'), false, '审批令牌不得回传给模型')

    const started = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })
    assert.equal(started.ok, true, JSON.stringify(started))
    assert.equal(started.workflowId, plan.workflowId)
    assert.equal(started.planId, plan.planId)
    assert.equal(started.status, 'running')
    assert.equal(started.started, true)
    assert.equal(started.correlationId, plan.correlationId)
    assert.match(started.requestCorrelationId, /^[0-9a-f-]{36}$/)

    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.ok, true, JSON.stringify(final))
    assert.equal(final.status, 'completed', JSON.stringify(final))
    assert.equal(final.counts.SUCCEEDED, plan.taskCount)
    assert.ok(final.tasks.every((task) => task.state === 'SUCCEEDED'))
    assert.equal(final.correlationId, plan.correlationId)
    assert.ok(executions.length === plan.taskCount)
    assert.ok(executions.every((execution) => execution.correlationId === plan.correlationId))
    assert.ok(executions.every((execution) => execution.requestCorrelationId === started.requestCorrelationId))
    assert.ok(mounted.service.store.db.prepare('SELECT COUNT(*) AS count FROM checkpoints WHERE project_id=?')
      .get(plan.projectId).count >= 2, 'run settlement persists a current checkpoint')
    assert.deepEqual(executed, plan.tasks.map((task) => task.id), '执行顺序必须遵守 DAG 拓扑顺序')

    const status = await mounted.tools.get('forge_status').execute({ workflowId: plan.workflowId })
    assert.equal(status.ok, true, JSON.stringify(status))
    assert.equal(status.workflowId, plan.workflowId)
    assert.equal(status.planId, plan.planId)
    assert.equal(status.status, 'completed')
    assert.equal(status.counts.SUCCEEDED, plan.taskCount)
    assert.equal(status.recovery?.checkpoint?.status, 'current')
    assert.equal(status.correlationId, plan.correlationId)
    assert.match(status.requestCorrelationId, /^[0-9a-f-]{36}$/)
    assert.notEqual(status.requestCorrelationId, started.requestCorrelationId)
    const statusAlias = await mounted.tools.get('forge_status').execute({ planId: plan.planId })
    assert.equal(statusAlias.ok, true)

    const report = await mounted.tools.get('forge_report').execute({ workflowId: plan.workflowId, format: 'markdown' })
    assert.equal(report.ok, true, JSON.stringify(report))
    assert.match(report.rendered, /completed/)
    assert.equal(report.report.tasks.length, plan.taskCount)
    assert.equal(report.correlationId, plan.correlationId)
    assert.equal(report.report.correlationId, plan.correlationId)
    assert.match(report.rendered, new RegExp(`correlationId: ${plan.correlationId}`))

    const events = mounted.service.store.db.prepare(
      'SELECT type,payload FROM events WHERE project_id=? ORDER BY seq',
    ).all(plan.projectId).map((row) => ({ type: row.type, payload: JSON.parse(row.payload) }))
    for (const type of ['tasks.added', 'workflow.created', 'checkpoint.created', 'task.claimed',
      'task.finished', 'artifact.registered', 'task.verified']) {
      const matching = events.filter((event) => event.type === type)
      assert.ok(matching.length > 0, `missing event ${type}`)
      assert.ok(matching.every((event) => event.payload.correlationId === plan.correlationId),
        `event ${type} must carry the workflow correlation id`)
    }
    const outputEvent = events.find((event) => event.type === 'task.finished' &&
      event.payload.state === 'succeeded' && event.payload.artifactHash)
    const outputArtifact = mounted.service.store.getArtifact(plan.projectId, outputEvent.payload.artifactHash)
    const envelope = JSON.parse(outputArtifact.content.toString('utf8'))
    assert.equal(envelope.kind, 'forge.task.output')
    assert.equal(envelope.correlationId, plan.correlationId)
    assert.equal(envelope.inputs.evidenceBindingDigest, plan.evidenceBindingDigest)
    assert.equal(envelope.inputs.planRevision, plan.revision)
    assert.equal(envelope.output.taskId, outputEvent.payload.id)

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

test('配置 workspaceRoot 时 forge_plan 初始化项目工作区目录树与 project.json', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const workspaceRoot = join(dir, 'forge-data')
  const mounted = mountPlugin({ dbPath, workspaceRoot })
  try {
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'workspace layout', mode: 'craft', acceptance: ['workspace exists'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const projectRoot = join(workspaceRoot, 'projects', plan.projectId)
    for (const folder of ['original', 'capture', 'evidence', 'analysis', 'specifications', 'build', 'checks', 'checkpoints', 'agents', 'reports']) {
      assert.equal((await stat(join(projectRoot, folder))).isDirectory(), true)
    }
    const metadata = JSON.parse(await readFile(join(projectRoot, 'project.json'), 'utf8'))
    assert.equal(metadata.id, plan.projectId)
    assert.equal(metadata.planMode, 'craft')
    assert.equal(metadata.workflowId, plan.workflowId)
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
    assert.equal(final.status, 'blocked')
    assert.ok(final.counts.FAILED >= 1)
    assert.ok(final.counts.BLOCKED >= 1)
    const failedReport = await mounted.tools.get('forge_report').execute({ workflowId: plan.workflowId })
    assert.equal(failedReport.ok, true, JSON.stringify(failedReport))
    assert.ok(failedReport.report.failed.length >= 1)
    assert.match(failedReport.rendered, /Failed or blocked/)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('宿主独立验证器：记录独立验证与检查项，报告区分已验证和未验证', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({
    dbPath, concurrency: 1, timeoutMs: 2000, selectAdapter: () => 'test',
    independentVerify: async ({ task }) => ({
      ok: true, verifier: 'host-independent-verifier', checks: [`adapter-output:${task.id}`],
    }),
  })
  try {
    mounted.service.registerAdapter('test', {
      async execute(task) { return { ok: true, taskId: task.id } },
      verify: (output) => output.ok === true,
    })
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'independent verification', mode: 'rea', acceptance: ['host verifier records evidence'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    assert.equal((await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })).ok, true)
    assert.equal((await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })).ok, true)
    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.status, 'completed', JSON.stringify(final))
    assert.ok(final.tasks.every((task) => task.verification?.independent === true))
    assert.ok(final.tasks.every((task) => task.verification?.verifier === 'host-independent-verifier'))
    const report = await mounted.tools.get('forge_report').execute({ workflowId: plan.workflowId })
    assert.equal(report.ok, true, JSON.stringify(report))
    assert.equal(report.report.verified.length, plan.taskCount)
    assert.equal(report.report.unverified.length, 0)
    assert.equal(report.report.residualRisks.some((risk) => risk.source === 'verification'), false)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('审批一次性：同一任务的自动重试必须重新获得审批，不得复用已消费的 nonce', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({
    dbPath, concurrency: 1, timeoutMs: 2000, selectAdapter: () => 'test',
    maxAttempts: 2, shouldRetry: async () => true,
  })
  try {
    const calls = []
    mounted.service.registerAdapter('test', {
      async execute(task) {
        calls.push(task.stage)
        if (task.stage === 'triage') throw Object.assign(new Error('transient upstream'), { code: 'TRANSIENT' })
        return { ok: true, taskId: task.id }
      },
      verify: (output) => output?.ok === true,
    })
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'approval replay prevention', mode: 'rea', acceptance: ['risky retry needs fresh approval'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    assert.equal((await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })).ok, true)
    assert.equal((await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })).ok, true)
    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.status, 'blocked', JSON.stringify(final))
    const triage = final.tasks.find((task) => task.stage === 'triage')
    assert.equal(triage.state, 'FAILED')
    assert.equal(triage.attempts, 2)
    assert.equal(calls.filter((stage) => stage === 'triage').length, 1, '重试不得复用已消费审批再次执行')
    assert.ok(final.counts.BLOCKED >= 1)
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
      return name === 'spawn' ? { name, capabilities: { agentPreset: true } } : undefined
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
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000,
    native: { verifyRolePreset: ({ preset }) => preset === 'forge-readonly' } }, { subagents })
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
    getProvider(name) { return name === 'spawn' ? { name, capabilities: { agentPreset: true } } : undefined },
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
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000,
    native: { verifyRolePreset: ({ preset }) => preset === 'forge-readonly' } }, { subagents })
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

test('P1-C/P1-A 证据门禁与重规划：缺证据停 needs_replan，写入证据后新 revision 完成', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' })
  try {
    mounted.service.registerAdapter('test', {
      async execute(task) { return { ok: true, taskId: task.id } },
      verify: (output) => output.ok === true,
    })
    const requiredEvidence = [{ kind: 'license-declaration', minTrust: 'observed' }]
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'evidence driven workflow', mode: 'hybrid', acceptance: ['evidence required before craft'],
      requiredEvidence,
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    assert.equal(plan.revision, 1)
    const approved = await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    const run = await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })
    assert.equal(run.ok, true, JSON.stringify(run))
    const blocked = await mounted.service.waitFor(plan.workflowId)
    assert.equal(blocked.status, 'needs_replan', JSON.stringify(blocked))
    assert.equal(blocked.counts.NEEDS_REPLAN, 1)
    assert.ok(blocked.counts.BLOCKED >= 1)
    const specTask = plan.tasks.find((task) => task.stage === 'spec')
    assert.equal(blocked.tasks.find((task) => task.id === specTask.id).state, 'NEEDS_REPLAN')

    const appended = await mounted.tools.get('forge_evidence').execute({
      action: 'append',
      workflowId: plan.workflowId,
      visibility: 'internal-analysis',
      artifactContent: 'raw license declaration',
      mediaType: 'text/plain',
      evidence: {
        schema_version: '1.0',
        id: 'ev-license-1',
        status: 'OBSERVED',
        claim: 'package declares MIT in its manifest',
        source: { product: 'test-collector' },
        timestamp: new Date().toISOString(),
        limitations: ['declaration extraction only; not a legal audit'],
        raw_reference: 'artifact:license text',
        evidence_type: 'license-declaration',
        scope: ['repo'],
      },
    })
    assert.equal(appended.ok, true, JSON.stringify(appended))
    assert.equal(appended.evidence.trustLevel, 'observed')
    const list = await mounted.tools.get('forge_evidence').execute({
      action: 'list', workflowId: plan.workflowId,
    })
    assert.equal(list.ok, true, JSON.stringify(list))
    assert.equal(list.count, 1)

    const replanned = await mounted.tools.get('forge_plan').execute({
      goal: 'evidence driven workflow', mode: 'hybrid', acceptance: ['evidence required before craft'],
      requiredEvidence, replanOf: plan.workflowId, replanReason: 'evidence now available',
    })
    assert.equal(replanned.ok, true, JSON.stringify(replanned))
    assert.notEqual(replanned.workflowId, plan.workflowId)
    assert.equal(replanned.projectId, plan.projectId)
    assert.equal(replanned.revision, 2)
    assert.equal(replanned.supersedes, plan.planId)
    const oldStatus = await mounted.tools.get('forge_status').execute({ workflowId: plan.workflowId })
    assert.equal(oldStatus.ok, true, JSON.stringify(oldStatus))
    assert.equal(oldStatus.status, 'needs_replan')
    assert.equal(oldStatus.revision, 1)

    const secondApprove = await mounted.tools.get('forge_approve').execute({ workflowId: replanned.workflowId })
    assert.equal(secondApprove.ok, true, JSON.stringify(secondApprove))
    const secondRun = await mounted.tools.get('forge_run').execute({ workflowId: replanned.workflowId })
    assert.equal(secondRun.ok, true, JSON.stringify(secondRun))
    const completed = await mounted.service.waitFor(replanned.workflowId)
    assert.equal(completed.status, 'completed', JSON.stringify(completed))
    assert.equal(completed.counts.SUCCEEDED, replanned.taskCount)
    const evidenceReport = await mounted.tools.get('forge_report').execute({ workflowId: replanned.workflowId })
    assert.equal(evidenceReport.ok, true, JSON.stringify(evidenceReport))
    assert.ok(evidenceReport.report.evidence.sources.some((source) =>
      source.id === 'ev-license-1' && source.source?.product === 'test-collector' &&
      source.limitations.includes('declaration extraction only; not a legal audit')))

    const revisions = await mounted.tools.get('forge_evidence').execute({
      action: 'revisions', workflowId: plan.workflowId, evidenceId: 'ev-license-1',
    })
    assert.equal(revisions.ok, true, JSON.stringify(revisions))
    assert.equal(revisions.count, 1)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('P1-C 规格绑定：被引用证据出现新 revision 时停 SPEC_STALE，重规划后重新绑定并完成', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' })
  try {
    const executed = []
    mounted.service.registerAdapter('test', {
      async execute(task) { executed.push(task.stage); return { ok: true, taskId: task.id } },
      verify: (output) => output.ok === true,
    })
    const projectId = mounted.service.store.createProject('spec-binding-project')
    const baseEvidence = {
      schema_version: '1.0', id: 'ev-license-1', status: 'OBSERVED',
      claim: 'license declaration from package manifest',
      source: { product: 'rea-triage' }, timestamp: new Date().toISOString(), limitations: [],
      raw_reference: 'manifest:package.json', evidence_type: 'license-declaration',
    }
    const first = await mounted.tools.get('forge_evidence').execute({
      action: 'append', projectId, evidence: baseEvidence, artifactContent: 'first snapshot',
    })
    assert.equal(first.ok, true, JSON.stringify(first))
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'spec bound to evidence', mode: 'craft', acceptance: ['spec binds evidence revisions'],
      projectId, requiredEvidence: [{ kind: 'license-declaration' }], specRef: { uri: 'spec://initial', revision: 1 },
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    assert.match(plan.evidenceBindingDigest, /^[0-9a-f]{64}$/)
    const revised = await mounted.tools.get('forge_evidence').execute({
      action: 'append', projectId,
      evidence: {
        ...baseEvidence, id: 'ev-license-2', supersedes: 'ev-license-1', claim: 'license declaration re-read',
      },
      artifactContent: 'second snapshot',
    })
    assert.equal(revised.ok, true, JSON.stringify(revised))
    assert.equal(revised.evidence.evidence.revision, 2)
    assert.equal((await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })).ok, true)
    assert.equal((await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })).ok, true)
    const staleState = await mounted.service.waitFor(plan.workflowId)
    assert.equal(staleState.status, 'needs_replan', JSON.stringify(staleState))
    assert.equal(staleState.counts.NEEDS_REPLAN, 1)
    assert.equal(executed.includes('spec'), false, '规格已 stale 时不得执行 spec 阶段')
    const staleReport = await mounted.tools.get('forge_report').execute({ workflowId: plan.workflowId })
    assert.equal(staleReport.ok, true, JSON.stringify(staleReport))
    assert.equal(staleReport.report.spec.stale, true)
    assert.ok(staleReport.report.spec.drift.changed.some((item) => item.id === 'ev-license-1'))
    assert.equal(staleReport.report.residualRisks.some((risk) => risk.source === 'spec'), true)

    const replanned = await mounted.tools.get('forge_plan').execute({
      goal: 'spec bound to evidence', mode: 'craft', acceptance: ['spec binds evidence revisions'],
      replanOf: plan.workflowId, replanReason: 'evidence revision changed',
      requiredEvidence: [{ kind: 'license-declaration' }], specRef: { uri: 'spec://initial', revision: 2 },
    })
    assert.equal(replanned.ok, true, JSON.stringify(replanned))
    assert.equal(replanned.revision, 2)
    assert.equal(replanned.supersedes, plan.planId)
    assert.equal(replanned.planId === plan.planId, false)
    assert.equal((await mounted.tools.get('forge_approve').execute({ workflowId: replanned.workflowId })).ok, true)
    assert.equal((await mounted.tools.get('forge_run').execute({ workflowId: replanned.workflowId })).ok, true)
    const completed = await mounted.service.waitFor(replanned.workflowId)
    assert.equal(completed.status, 'completed', JSON.stringify(completed))
    assert.equal(executed.includes('spec'), true)
    assert.ok(completed.tasks.every((task) =>
      task.inputs?.specRef?.revision === 2 &&
      task.inputs?.planRevision === 2 &&
      task.inputs?.evidenceBindingDigest === replanned.evidenceBindingDigest))
    const currentReport = await mounted.tools.get('forge_report').execute({ workflowId: replanned.workflowId })
    assert.equal(currentReport.report.spec.stale, false)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('forge_evidence import-craft：把 Craft 文件证据桥接到 SQLite 账本并只导入新增记录', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const root = join(dir, 'craft')
  mkdirSync(join(root, 'investigation'), { recursive: true })
  const record = {
    schema_version: '1.0', id: 'craft-file-1', status: 'OBSERVED',
    claim: 'source file was read', source: { product: 'craft-mode' },
    timestamp: new Date().toISOString(), environment: { os: 'test', runtime: 'node' },
    limitations: ['fixture only'], location: { path: 'src/a.js' }, evidence_type: 'source-file',
  }
  writeFileSync(join(root, 'investigation', 'evidence.jsonl'), JSON.stringify(record) + '\n')
  const mounted = mountPlugin({ dbPath, importRoots: [root] })
  try {
    const projectId = mounted.service.store.createProject('craft-bridge-service')
    const first = await mounted.tools.get('forge_evidence').execute({
      action: 'import-craft', projectId, root,
    })
    assert.equal(first.ok, true, JSON.stringify(first))
    assert.deepEqual(first.imported, ['craft-file-1'])
    assert.match(first.requestCorrelationId, /^[0-9a-f-]{36}$/)
    assert.equal(first.correlationId, first.requestCorrelationId)
    const craftEvents = mounted.service.store.db.prepare(
      "SELECT type,payload FROM events WHERE project_id=? AND type IN ('evidence.appended','artifact.registered') ORDER BY seq",
    ).all(projectId).map((row) => ({ type: row.type, payload: JSON.parse(row.payload) }))
    assert.ok(craftEvents.length >= 2)
    assert.ok(craftEvents.every((event) => event.payload.correlationId === first.correlationId),
      'Craft import artifact and evidence events must carry the request correlation id')
    const list = await mounted.tools.get('forge_evidence').execute({
      action: 'list', projectId,
    })
    assert.equal(list.ok, true, JSON.stringify(list))
    assert.equal(list.count, 1)
    assert.equal(list.items[0].evidence.source_ref, 'src/a.js')
    assert.ok(list.items[0].evidence.scope.includes('craft'))
    const retrieved = await mounted.tools.get('forge_evidence').execute({
      action: 'retrieve', projectId, query: 'source file', includeGraph: false,
    })
    assert.equal(retrieved.ok, true, JSON.stringify(retrieved))
    assert.ok(retrieved.stages.fulltext.ids.includes('craft-file-1'))
    assert.equal(retrieved.stages.vector.available, false)
    const second = await mounted.tools.get('forge_evidence').execute({
      action: 'import-craft', projectId, root,
    })
    assert.equal(second.ok, true, JSON.stringify(second))
    assert.deepEqual(second.imported, [])
    assert.deepEqual(second.skipped, ['craft-file-1'])

    const denied = await mounted.tools.get('forge_evidence').execute({
      action: 'import-craft', projectId, root: dir,
    })
    assert.equal(denied.ok, false)
    assert.equal(denied.error_code, 'IMPORT_ROOT_DENIED')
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

test('审批持久化：服务重启后未消费的审批仍能授权执行，执行后全部标记为已消费', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const first = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' })
  let workflowId
  let projectId
  let taskCount
  try {
    const plan = await first.tools.get('forge_plan').execute({
      goal: 'approval survives restart', mode: 'rea', acceptance: ['persisted approval grants once'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    workflowId = plan.workflowId
    projectId = plan.projectId
    taskCount = plan.taskCount
    const approved = await first.tools.get('forge_approve').execute({ workflowId })
    assert.equal(approved.ok, true, JSON.stringify(approved))
    assert.equal(approved.approvedCount, plan.taskCount)
    assert.equal(first.service.store.listApprovals(projectId).length, plan.taskCount)
  } finally {
    await first.cleanup()
  }
  const second = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' })
  try {
    const executed = []
    second.service.registerAdapter('test', {
      async execute(task) { executed.push(task.id); return { taskId: task.id } },
      verify: (output, task) => output?.taskId === task.id,
    })
    const run = await second.tools.get('forge_run').execute({ workflowId })
    assert.equal(run.ok, true, JSON.stringify(run))
    const final = await second.service.waitFor(workflowId)
    assert.equal(final.ok, true, JSON.stringify(final))
    assert.equal(final.status, 'completed', JSON.stringify(final))
    assert.equal(executed.length, taskCount)
    const approvals = second.service.store.listApprovals(projectId)
    assert.equal(approvals.length, taskCount)
    assert.ok(approvals.every((approval) => approval.consumed_at !== null),
      'each persisted approval must be consumed exactly once during the run')
  } finally {
    await second.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('registerAdapter / unregisterAdapter：注销后不可再选，已打开数据库时写入注册审计事件', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath, concurrency: 1, timeoutMs: 2000, selectAdapter: () => 'switchable' })
  try {
    const adapter = { async execute() { return { ok: true } }, verify: () => true }
    assert.deepEqual(mounted.service.registerAdapter('switchable', adapter), { ok: true, name: 'switchable' })
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'adapter lifecycle', mode: 'rea', acceptance: ['adapter can be replaced'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    assert.equal(mounted.service.unregisterAdapter('switchable').ok, true)
    assert.equal(mounted.service.unregisterAdapter('switchable').error_code, 'ADAPTER_NOT_FOUND')
    assert.equal(mounted.service.registerAdapter('switchable', adapter).ok, true)
    const audit = mounted.service.store.db.prepare(
      "SELECT type, payload FROM events WHERE project_id=? AND type IN ('adapter.registered','adapter.unregistered') ORDER BY seq",
    ).all(plan.projectId).map((row) => ({ type: row.type, payload: JSON.parse(row.payload) }))
    assert.ok(audit.some((event) => event.type === 'adapter.registered' && event.payload.name === 'switchable'))
    assert.ok(audit.some((event) => event.type === 'adapter.unregistered' && event.payload.name === 'switchable'))
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('forge_knowledge 与 forge_ui：知识追加/检索及离线只读仪表盘', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const mounted = mountPlugin({ dbPath })
  try {
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'knowledge and dashboard', mode: 'craft', acceptance: ['knowledge is visible'],
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const appended = await mounted.tools.get('forge_knowledge').execute({
      action: 'append', projectId: plan.projectId,
      knowledge: {
        schema_version: '1.0', id: 'k-1', kind: 'fact', title: '页面结构',
        content: 'Recorded layout summary', created_at: '2026-12-31T00:00:00.000Z',
        tags: ['layout'], source_evidence_ids: ['ev-1'],
      },
    })
    assert.equal(appended.ok, true, JSON.stringify(appended))
    assert.equal(appended.item.revision, 1)
    const retrieved = await mounted.tools.get('forge_knowledge').execute({
      action: 'retrieve', projectId: plan.projectId, query: 'layout',
    })
    assert.equal(retrieved.ok, true, JSON.stringify(retrieved))
    assert.ok(retrieved.stages.tags.ids.includes('k-1'))
    const ui = await mounted.tools.get('forge_ui').execute({
      action: 'render', workflowId: plan.workflowId,
    })
    assert.equal(ui.ok, true, JSON.stringify(ui))
    assert.match(ui.html, /知识库/)
    assert.match(ui.html, /k-1/)
    assert.match(ui.html, /Content-Security-Policy/)
    assert.equal(ui.html.includes('<script'), false)
    assert.ok(ui.bytes > 100)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Craft 自动构建接线：forge_plan.craft 在 forge_run 中准备合同、登记 artifact 并注入 BuildWorkspace', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db'), workspaceRoot = join(dir, 'forge-data')
  const mounted = mountPlugin({ dbPath, workspaceRoot, concurrency: 1, timeoutMs: 5000, selectAdapter: () => 'test' })
  try {
    const project = mounted.service.store.createProject('craft-build')
    const appended = await mounted.tools.get('forge_evidence').execute({
      action: 'append', projectId: project, visibility: 'public-observation',
      artifactContent: 'captured observation',
      evidence: {
        schema_version: '1.0', id: 'ev-craft-1', status: 'OBSERVED', claim: 'captured layout',
        source: { product: 'test' }, timestamp: '2026-12-31T00:00:00.000Z',
        limitations: [], raw_reference: 'capture/page.txt',
      },
    })
    assert.equal(appended.ok, true, JSON.stringify(appended))
    const craft = {
      mode: 'clean-room',
      rules: [{ text: 'Use captured layout', evidenceIds: ['ev-craft-1'] }],
      requirements: {
        goal: '复刻设置页的布局与交互', scope: { include: ['设置页'], exclude: [] },
        inputs: ['capture/page.txt'], outputs: ['app/index.html'], environment: { runtime: 'node >= 20' },
        acceptance: ['自检通过'], open_questions: [],
      },
      plan: { steps: [{
        id: 'S1', goal: '搭骨架', inputs: ['spec.md'], outputs: ['app/index.html'],
        preconditions: [], depends_on: [], risk: 'low', verification: '能打开', token_budget: 5000,
      }] },
      specText: [
        '## 项目目标', '复刻设置页', '## 功能清单', '1. 渲染设置项', '## 非功能需求', '首屏 < 1s',
        '## 架构设计', '单页', '## 数据结构', 'Setting{}', '## 接口设计', 'GET /api',
        '## 安全要求', '不读 JS', '## 测试要求', 'node --test', '## 验收标准', '- [ ] 一致',
        '## 风险和限制', '- 不做付费墙', '## 证据索引', '- ev-craft-1', '未证实项：待确认',
      ].join('\n'),
    }
    const plan = await mounted.tools.get('forge_plan').execute({
      goal: 'craft automatic build wiring', mode: 'craft', projectId: project,
      acceptance: ['build contract is prepared'], craft,
    })
    assert.equal(plan.ok, true, JSON.stringify(plan))
    const captured = []
    let contextWorkspace = null
    mounted.service.registerAdapter('test', {
      async execute(task, options) {
        captured.push(task)
        if (options.context?.buildWorkspace) contextWorkspace = options.context.buildWorkspace
        return { taskId: task.id }
      },
      verify: (output, task) => output?.taskId === task.id,
    })
    assert.equal((await mounted.tools.get('forge_approve').execute({ workflowId: plan.workflowId })).ok, true)
    assert.equal((await mounted.tools.get('forge_run').execute({ workflowId: plan.workflowId })).ok, true)
    const final = await mounted.service.waitFor(plan.workflowId)
    assert.equal(final.status, 'completed', JSON.stringify(final))
    const buildTask = captured.find((task) => task.stage === 'build')
    assert.ok(buildTask, 'build task must execute')
    assert.match(buildTask.buildContractHash, /^[0-9a-f]{64}$/)
    assert.equal(buildTask.buildContract.mode, 'clean-room')
    assert.equal(buildTask.buildContract.evidence[0].id, 'ev-craft-1')
    const artifact = mounted.service.store.getArtifact(project, buildTask.buildContractHash)
    assert.ok(artifact)
    assert.equal(JSON.parse(artifact.content.toString('utf8')).mode, 'clean-room')
    assert.ok(contextWorkspace && typeof contextWorkspace.write === 'function', 'BuildWorkspace must be injected')
    const finished = mounted.service.store.db.prepare(
      "SELECT payload FROM events WHERE project_id=? AND type='task.finished' AND json_extract(payload,'$.id')=?",
    ).get(project, buildTask.id)
    assert.equal(JSON.parse(finished.payload).inputs.buildContractHash, buildTask.buildContractHash)
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('forge_rea：12 域能力矩阵、本地 triage 与宿主授权后的提供器路由', async () => {
  const dir = tempDir()
  const dbPath = join(dir, 'forge.db')
  const seen = []
  const mounted = mountPlugin({
    dbPath,
    reaAuthorizer: async (request) => {
      seen.push(request)
      return request.capability !== 'denied-capability'
    },
    reaProviders: [{
      id: 'mock-rea', version: '1.0.0', capabilities: ['function-analysis'],
      healthCheck: () => true,
      async analyze(capability, input) {
        return { capability, input, functions: ['main'], complete: false, limitations: ['mock provider'] }
      },
    }],
  })
  try {
    const tool = mounted.tools.get('forge_rea')
    assert.ok(tool, 'plugin must register forge_rea')
    const matrix = await tool.execute({ action: 'capabilities' })
    assert.equal(matrix.ok, true, JSON.stringify(matrix))
    assert.equal(matrix.capabilities.length, 12)
    const functionAnalysis = matrix.capabilities.find((entry) => entry.id === 'function-analysis')
    assert.equal(functionAnalysis.provider_required, true)
    assert.equal(functionAnalysis.available, true)
    assert.deepEqual(functionAnalysis.providers, ['mock-rea'])
    const path = join(dir, 'sample.bin')
    writeFileSync(path, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 0, 0, 0, 65, 66, 67, 68, 0]))
    const local = await tool.execute({ action: 'analyze', capability: 'triage', input: { path } })
    assert.equal(local.ok, true, JSON.stringify(local))
    assert.equal(local.source, 'local')
    assert.equal(local.result.format, 'ELF')
    assert.equal(seen.at(-1).providerId, null)
    const provided = await tool.execute({
      action: 'analyze', capability: 'function-analysis', input: { path: 'sample.bin' },
    })
    assert.equal(provided.ok, true, JSON.stringify(provided))
    assert.equal(provided.source, 'provider')
    assert.equal(provided.providerId, 'mock-rea')
    assert.deepEqual(provided.result.functions, ['main'])
    assert.equal(seen.at(-1).capability, 'function-analysis')
    assert.equal(seen.at(-1).providerId, null)
    const resources = mounted.service.resources()
    assert.equal(resources.scope, 'process')
    assert.equal(resources.scheduler.maxConcurrent, 32)
    assert.equal(resources.scheduler.active, 0)
    assert.deepEqual(resources.workspaceLocks, { locked: [], waiting: 0 })
  } finally {
    await mounted.cleanup()
    rmSync(dir, { recursive: true, force: true })
  }
})
