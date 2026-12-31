/**
 * ForgeService: plugin-level application service for the orchestration stack.
 *
 * One ForgeService owns at most one DurableStore and one AdapterRegistry for the
 * lifetime of the plugin. Loading the plugin only constructs this service and
 * registers tools; the database is opened lazily on the first workflow call.
 *
 * Registered adapters execute tasks. Their per-task execution still passes
 * through the policy authorizer; forge_approve records time-limited approvals
 * bound to project/task/adapter/attempt. The host (DSH) is responsible for
 * asking the user before forge_approve is allowed to do that.
 */

import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

import { ForgeStore } from '../core/durable-store.js'
import { planGoal, submitPlan, validatePlan } from './planner.js'
import { AdapterRegistry, createPolicyAuthorizer, runReadyTasks } from './runtime.js'
import { approvalDigest, decide, grantApproval, verifyApproval } from '../security/policy.js'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''
const stringArray = (value) => Array.isArray(value) && value.every((item) => nonEmpty(item))
const messageOf = (error) => error instanceof Error ? error.message : String(error)

function safeMessage(error, storePath) {
  let text = error instanceof Error ? error.message : String(error)
  if (typeof storePath === 'string' && storePath !== ':memory:') text = text.split(storePath).join('<forge-db>')
  const home = homedir()
  if (typeof home === 'string' && home.length > 1) text = text.split(home).join('<home>')
  return text.slice(0, 1000)
}

const DEFAULT_APPROVAL_TTL_MS = 5 * 60 * 1000
const MAX_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000

function defaultDbPath() {
  const configured = process.env.DSH_FORGE_DB
  if (typeof configured === 'string' && configured.trim() !== '') return configured.trim()
  const home = nonEmpty(process.env.DSH_HOME) ? process.env.DSH_HOME.trim() : join(homedir(), '.dsh')
  return join(home, 'forge', 'forge.db')
}

function invalidArguments(errors) {
  return { ok: false, error_code: 'INVALID_ARGUMENTS', errors }
}

function readWorkflowId(input) {
  if (!isObject(input)) return { error: 'input must be an object' }
  const hasWorkflow = input.workflowId !== undefined
  const hasPlan = input.planId !== undefined
  if (hasWorkflow && !nonEmpty(input.workflowId)) return { error: 'workflowId must be a non-empty string' }
  if (hasPlan && !nonEmpty(input.planId)) return { error: 'planId must be a non-empty string' }
  if (hasWorkflow && hasPlan && input.workflowId !== input.planId) {
    return { error: 'workflowId and planId must refer to the same workflow' }
  }
  const id = hasWorkflow ? input.workflowId : input.planId
  if (!nonEmpty(id)) return { error: 'workflowId is required' }
  return { id: id.trim() }
}

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

function renderWorkflowReport(report) {
  const lines = [
    `# Forge workflow ${escapeCell(report.workflowId)}`,
    '',
    `- status: ${escapeCell(report.status)}`,
    `- mode: ${escapeCell(report.mode)}`,
    `- goal: ${escapeCell(report.goal)}`,
    `- cancelRequested: ${report.cancelRequested}`,
    '',
    '| task | stage | role | state | attempts |',
    '| --- | --- | --- | --- | --- |',
    ...report.tasks.map((task) => `| ${escapeCell(task.id)} | ${escapeCell(task.stage)} | ${escapeCell(task.role)} | ${escapeCell(task.state)} | ${task.attempts} |`),
    '',
    '> 编排报告仅反映已持久化任务状态；不替代独立验证、证据台账校验或产物审计。',
  ]
  return lines.join('\n')
}

export class ForgeService {
  #store = null
  #storePath
  #ownsStore
  #registry
  #selectAdapter
  #authorize
  #approvals = new Map()
  #workflows = new Map()
  #closed = false
  #shutdownPromise = null
  #concurrency
  #timeoutMs
  #maxExecutions
  #maxAttempts
  #shouldRetry

  constructor(options = {}) {
    if (!isObject(options)) throw new TypeError('ForgeService options must be an object')
    if (options.store !== undefined && options.dbPath !== undefined) {
      throw new Error('Specify either store or dbPath, not both')
    }
    if (options.store !== undefined &&
        (typeof options.store?.getTaskState !== 'function' || typeof options.store?.addTasks !== 'function')) {
      throw new Error('Invalid store')
    }
    if (options.dbPath !== undefined && !nonEmpty(options.dbPath)) throw new Error('Invalid database path')
    this.#store = options.store ?? null
    this.#ownsStore = options.store === undefined
    this.#storePath = options.dbPath ?? defaultDbPath()
    this.#registry = options.registry ?? new AdapterRegistry()
    this.#selectAdapter = options.selectAdapter ?? ((task) => {
      if (this.#registry.has(task.role)) return task.role
      if (this.#registry.has('dsh-native')) return 'dsh-native'
      return task.role
    })
    if (typeof this.#selectAdapter !== 'function') throw new Error('selectAdapter must be a function')
    this.#authorize = options.authorize ?? createPolicyAuthorizer((scope) => this.#findApproval(scope))
    if (typeof this.#authorize !== 'function') throw new Error('authorize must be a function')
    this.#concurrency = options.concurrency ?? 2
    this.#timeoutMs = options.timeoutMs ?? 55000
    this.#maxExecutions = options.maxExecutions ?? 1000
    this.#maxAttempts = options.maxAttempts ?? 1
    this.#shouldRetry = options.shouldRetry
    if (typeof this.#shouldRetry !== 'undefined' && typeof this.#shouldRetry !== 'function') {
      throw new Error('shouldRetry must be a function when provided')
    }
    if (options.adapters !== undefined) {
      const entries = options.adapters instanceof Map ? options.adapters.entries() : Object.entries(options.adapters)
      for (const [name, adapter] of entries) this.#registry.register(name, adapter)
    }
  }

  get store() {
    return this.#ensureStore()
  }

  #closedResult() {
    return { ok: false, error_code: 'SERVICE_CLOSED', error: 'ForgeService is shut down' }
  }

  #ensureStore() {
    if (this.#closed) throw new Error('ForgeService is shut down')
    if (this.#store === null) {
      if (this.#storePath !== ':memory:') mkdirSync(dirname(this.#storePath), { recursive: true })
      this.#store = new ForgeStore(this.#storePath)
    }
    return this.#store
  }

  #findApproval(scope) {
    const digest = approvalDigest('adapter.execute', scope)
    const approval = this.#approvals.get(digest)
    if (!approval) return null
    const verdict = verifyApproval(approval, { action: 'adapter.execute', scope }, Date.now())
    if (!verdict.ok) {
      this.#approvals.delete(digest)
      return null
    }
    return approval
  }

  #newRecord({ workflowId, planId, project, plan, planHash }) {
    return {
      workflowId,
      planId,
      project,
      plan,
      planHash,
      controller: null,
      runPromise: null,
      parentAgent: null,
      settled: false,
      started: false,
      cancelRequested: false,
      results: [],
      error: null,
    }
  }

  #loadRecord(workflowId) {
    const existing = this.#workflows.get(workflowId)
    if (existing) return existing
    const store = this.#ensureStore()
    const meta = store.getWorkflow(workflowId)
    if (!meta) return null
    const artifact = store.getArtifact(meta.projectId, meta.planHash)
    if (!artifact) throw new Error('Workflow plan artifact is missing')
    const plan = JSON.parse(Buffer.from(artifact.content).toString('utf8'))
    const validation = validatePlan(plan)
    if (!validation.valid) throw new Error('Persisted workflow plan is invalid')
    if (plan.id !== meta.planId) throw new Error('Workflow plan identity mismatch')
    const record = this.#newRecord({
      workflowId,
      planId: meta.planId,
      project: meta.projectId,
      plan,
      planHash: meta.planHash,
    })
    this.#workflows.set(workflowId, record)
    return record
  }

  #enrichTask(record, task) {
    const planned = record.plan.tasks.find((item) => item.id === task.id)
    if (!planned) throw new Error('Task does not belong to the workflow plan')
    return { ...planned, ...task, role: planned.role, stage: planned.stage, title: planned.title, dependencies: planned.dependencies }
  }

  #resolveAdapter(record, task) {
    return this.#selectAdapter(this.#enrichTask(record, task))
  }

  #summarize(record) {
    const store = this.#ensureStore()
    const rows = store.listTaskSummaries(record.project, record.plan.tasks.map((task) => task.id))
    const rowById = new Map(rows.map((row) => [row.id, row]))
    const counts = {
      READY: 0,
      RUNNING: 0,
      SUCCEEDED: 0,
      FAILED: 0,
      PAUSED: 0,
      CANCELLED: 0,
      REJECTED: 0,
      NEEDS_APPROVAL: 0,
    }
    const tasks = record.plan.tasks.map((planned) => {
      const row = rowById.get(planned.id)
      const state = typeof row?.taskState?.status === 'string' ? row.taskState.status : 'UNKNOWN'
      counts[state] = (counts[state] ?? 0) + 1
      return {
        id: planned.id,
        stage: planned.stage,
        role: planned.role,
        state,
        attempts: row?.attempts ?? 0,
        dependencies: [...(planned.dependencies ?? [])],
      }
    })
    const active = Boolean(record.runPromise && !record.settled)
    let status
    if (active) status = record.cancelRequested ? 'cancel_requested' : 'running'
    else if ((counts.RUNNING ?? 0) > 0) status = record.cancelRequested ? 'cancel_requested' : 'running'
    else if ((counts.FAILED ?? 0) > 0) status = 'failed'
    else if ((counts.PAUSED ?? 0) > 0) status = 'paused'
    else if (tasks.length > 0 && (counts.SUCCEEDED ?? 0) === tasks.length) status = 'completed'
    else if (record.cancelRequested) status = 'cancel_requested'
    else if ((counts.CANCELLED ?? 0) > 0 && (counts.CANCELLED ?? 0) + (counts.SUCCEEDED ?? 0) === tasks.length) status = 'cancelled'
    else if (record.started || (counts.SUCCEEDED ?? 0) > 0 || (counts.FAILED ?? 0) > 0 || (counts.PAUSED ?? 0) > 0) status = 'incomplete'
    else status = 'planned'
    return {
      workflowId: record.workflowId,
      planId: record.planId,
      projectId: record.project,
      mode: record.plan.mode,
      goal: record.plan.goal,
      status,
      active,
      cancelRequested: record.cancelRequested,
      taskCount: tasks.length,
      counts,
      ...(record.error ? { error: record.error } : {}),
      tasks,
    }
  }

  /** Create, validate and persist a plan. Writes plan, tasks and workflow metadata. */
  async plan(input = {}) {
    if (this.#closed) return this.#closedResult()
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const errors = []
    if (!nonEmpty(input.goal)) errors.push('goal must be a non-empty string')
    if (!['rea', 'craft', 'hybrid'].includes(input.mode)) errors.push('mode must be one of rea, craft, hybrid')
    if (input.constraints !== undefined && !stringArray(input.constraints)) errors.push('constraints must be an array of non-empty strings')
    if (!stringArray(input.acceptance) || input.acceptance.length === 0) errors.push('acceptance must be a non-empty array of non-empty strings')
    if (input.maxTasks !== undefined && (!Number.isSafeInteger(input.maxTasks) || input.maxTasks < 1 || input.maxTasks > 100)) {
      errors.push('maxTasks must be an integer between 1 and 100')
    }
    if (input.projectId !== undefined && !nonEmpty(input.projectId)) errors.push('projectId must be a non-empty string when provided')
    if (input.projectName !== undefined && !nonEmpty(input.projectName)) errors.push('projectName must be a non-empty string when provided')
    if (input.projectId !== undefined && input.projectName !== undefined) errors.push('Specify either projectId or projectName, not both')
    if (errors.length > 0) return invalidArguments(errors)

    const policy = decide({ action: 'workflow.plan', capability: 'WRITE', scope: { projectId: input.projectId ?? null } })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }

    try {
      // Validate and build the plan before touching durable state, so a
      // rejected plan leaves neither a project row nor a plan artifact.
      const plan = planGoal({
        goal: input.goal,
        mode: input.mode,
        constraints: input.constraints ?? [],
        acceptance: input.acceptance,
        maxTasks: input.maxTasks ?? 20,
      })
      const store = this.#ensureStore()
      let project
      if (input.projectId !== undefined) {
        const existing = store.getProject(input.projectId)
        if (!existing) return { ok: false, error_code: 'PROJECT_NOT_FOUND', error: 'Project not found' }
        project = existing.id
      } else {
        const name = nonEmpty(input.projectName) ? input.projectName.trim() : `forge: ${input.goal.trim().slice(0, 120)}`
        project = store.createProject(name)
      }
      const submitted = submitPlan(store, project, plan)
      store.recordWorkflow(project, {
        workflowId: plan.id,
        planId: plan.id,
        planHash: submitted.planHash,
        mode: plan.mode,
        taskCount: submitted.taskCount,
      })
      this.#workflows.set(plan.id, this.#newRecord({
        workflowId: plan.id,
        planId: plan.id,
        project,
        plan,
        planHash: submitted.planHash,
      }))
      return {
        ok: true,
        workflowId: plan.id,
        planId: plan.id,
        planHash: submitted.planHash,
        projectId: project,
        mode: plan.mode,
        status: 'planned',
        taskCount: submitted.taskCount,
        tasks: plan.tasks.map((task) => ({
          id: task.id,
          stage: task.stage,
          role: task.role,
          dependencies: [...task.dependencies],
        })),
      }
    } catch (error) {
      return { ok: false, error_code: 'PLAN_FAILED', error: safeMessage(error, this.#storePath) }
    }
  }

  async status(input = {}) {
    if (this.#closed) return this.#closedResult()
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const policy = decide({ action: 'workflow.read', capability: 'READ' })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    try {
      const record = this.#loadRecord(idInfo.id)
      if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
      return { ok: true, ...this.#summarize(record) }
    } catch (error) {
      return { ok: false, error_code: 'STATUS_FAILED', error: safeMessage(error, this.#storePath) }
    }
  }

  async run(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const policy = decide({ action: 'workflow.run', capability: 'EXECUTE', scope: { workflowId: idInfo.id } })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    let record
    try {
      record = this.#loadRecord(idInfo.id)
    } catch (error) {
      return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
    }
    if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
    if (record.runPromise && !record.settled) {
      return {
        ok: true,
        workflowId: record.workflowId,
        planId: record.planId,
        status: record.cancelRequested ? 'cancel_requested' : 'running',
        started: false,
        alreadyRunning: true,
      }
    }
    const parentAgent = isObject(options) && options.parentAgent !== undefined ? options.parentAgent : null
    for (const planned of record.plan.tasks) {
      try {
        const adapterName = this.#resolveAdapter(record, planned)
        if (this.#registry.get(adapterName)?.requiresCallerAgent === true && !parentAgent) {
          return {
            ok: false,
            error_code: 'DSH_AGENT_REQUIRED',
            error: 'DSH-native scheduling requires forge_run to be invoked by a live DSH Agent',
          }
        }
      } catch {
        // Missing/unregistered adapters are reported per task by the Runtime.
      }
    }
    let store
    try {
      store = this.#ensureStore()
    } catch (error) {
      return { ok: false, error_code: 'STORE_UNAVAILABLE', error: safeMessage(error, this.#storePath) }
    }
    record.controller = new AbortController()
    record.parentAgent = parentAgent
    record.cancelRequested = false
    record.settled = false
    record.started = true
    record.error = null
    record.results = []
    const taskIds = record.plan.tasks.map((task) => task.id)
    record.runPromise = (async () => {
      try {
        record.results = await runReadyTasks({
          store,
          project: record.project,
          registry: this.#registry,
          selectAdapter: (task) => this.#resolveAdapter(record, task),
          prepareTask: (task) => this.#enrichTask(record, task),
          authorize: this.#authorize,
          concurrency: this.#concurrency,
          timeoutMs: this.#timeoutMs,
          signal: record.controller.signal,
          taskIds,
          maxExecutions: this.#maxExecutions,
          maxAttempts: this.#maxAttempts,
          shouldRetry: this.#shouldRetry,
          context: {
            parentAgent: record.parentAgent,
            getDependencyResults: (taskId) => store.getDependencyResults(record.project, taskId),
          },
        })
      } catch (error) {
        record.error = safeMessage(error, this.#storePath)
      } finally {
        record.parentAgent = null
        record.settled = true
      }
    })()
    return {
      ok: true,
      workflowId: record.workflowId,
      planId: record.planId,
      status: 'running',
      started: true,
    }
  }

  async cancel(input = {}) {
    if (this.#closed) return this.#closedResult()
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const policy = decide({ action: 'workflow.cancel', capability: 'WRITE', scope: { workflowId: idInfo.id } })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    let record
    try {
      record = this.#loadRecord(idInfo.id)
    } catch (error) {
      return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
    }
    if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
    const active = Boolean(record.runPromise && !record.settled)
    if (!active) {
      let summary
      try {
        summary = this.#summarize(record)
      } catch (error) {
        return { ok: false, error_code: 'STATUS_FAILED', error: safeMessage(error, this.#storePath) }
      }
      return {
        ok: true,
        workflowId: record.workflowId,
        planId: record.planId,
        status: summary.status,
        cancelRequested: record.cancelRequested,
        requested: false,
        note: 'No active run to cancel',
      }
    }
    record.cancelRequested = true
    try {
      record.controller.abort(new Error('Workflow cancel requested'))
    } catch { /* already aborted */ }
    return {
      ok: true,
      workflowId: record.workflowId,
      planId: record.planId,
      status: 'cancel_requested',
      cancelRequested: true,
      requested: true,
      terminated: false,
      note: 'Cancellation requested; actual task state must be read from forge_status',
    }
  }

  async approve(input = {}) {
    if (this.#closed) return this.#closedResult()
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const errors = []
    if (input.taskId !== undefined && !nonEmpty(input.taskId)) errors.push('taskId must be a non-empty string when provided')
    const ttlMs = input.ttlMs ?? DEFAULT_APPROVAL_TTL_MS
    if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > MAX_APPROVAL_TTL_MS) {
      errors.push(`ttlMs must be an integer between 1 and ${MAX_APPROVAL_TTL_MS}`)
    }
    if (errors.length > 0) return invalidArguments(errors)
    const policy = decide({
      action: 'workflow.approve',
      capability: 'SYSTEM',
      scope: { workflowId: idInfo.id, taskId: input.taskId ?? null },
    })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    let record
    try {
      record = this.#loadRecord(idInfo.id)
    } catch (error) {
      return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
    }
    if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
    let rows
    try {
      const store = this.#ensureStore()
      rows = store.listTaskSummaries(record.project, record.plan.tasks.map((task) => task.id))
    } catch (error) {
      return { ok: false, error_code: 'STATUS_FAILED', error: safeMessage(error, this.#storePath) }
    }
    const rowById = new Map(rows.map((row) => [row.id, row]))
    const plannedTasks = input.taskId === undefined
      ? record.plan.tasks
      : record.plan.tasks.filter((task) => task.id === input.taskId)
    if (plannedTasks.length === 0) return { ok: false, error_code: 'TASK_NOT_FOUND', error: 'Task not found in workflow' }
    const approved = []
    const failures = []
    for (const planned of plannedTasks) {
      const row = rowById.get(planned.id)
      const state = row?.taskState?.status
      if (state === 'SUCCEEDED' || state === 'CANCELLED' || state === 'REJECTED' || state === 'RUNNING') continue
      const attempt = (row?.attempts ?? 0) + 1
      let adapterName
      try {
        adapterName = this.#resolveAdapter(record, { ...planned, attempt })
      } catch (error) {
        failures.push({ taskId: planned.id, error: safeMessage(error, this.#storePath) })
        continue
      }
      if (!nonEmpty(adapterName)) {
        failures.push({ taskId: planned.id, error: 'No adapter selected for task' })
        continue
      }
      const scope = { project: record.project, taskId: planned.id, adapterName, attempt }
      const granted = grantApproval({ action: 'adapter.execute', scope, actor: 'dsh-user', ttlMs })
      if (!granted.ok) {
        failures.push({ taskId: planned.id, error: granted.error })
        continue
      }
      this.#approvals.set(granted.approval.digest, granted.approval)
      approved.push({
        taskId: planned.id,
        adapterName,
        attempt,
        expiresAt: granted.approval.expires_at,
      })
    }
    return {
      ok: failures.length === 0,
      workflowId: record.workflowId,
      planId: record.planId,
      approved,
      approvedCount: approved.length,
      ...(failures.length > 0 ? { failures } : {}),
    }
  }

  async report(input = {}) {
    if (this.#closed) return this.#closedResult()
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const format = input.format ?? 'markdown'
    if (format !== 'json' && format !== 'markdown') return invalidArguments(['format must be json or markdown'])
    const policy = decide({ action: 'report.build', capability: 'READ' })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    let summary
    try {
      const record = this.#loadRecord(idInfo.id)
      if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
      summary = this.#summarize(record)
    } catch (error) {
      return { ok: false, error_code: 'REPORT_FAILED', error: safeMessage(error, this.#storePath) }
    }
    const report = {
      schema_version: '1.0',
      kind: 'forge.workflow.report',
      workflowId: summary.workflowId,
      planId: summary.planId,
      goal: summary.goal,
      mode: summary.mode,
      status: summary.status,
      cancelRequested: summary.cancelRequested,
      generated_at: new Date().toISOString(),
      counts: summary.counts,
      tasks: summary.tasks,
      limitations: ['编排报告仅反映已持久化任务状态；不替代独立验证、证据台账校验或产物审计。'],
    }
    return {
      ok: true,
      workflowId: summary.workflowId,
      planId: summary.planId,
      format,
      report,
      ...(format === 'markdown' ? { rendered: renderWorkflowReport(report) } : {}),
    }
  }

  registerAdapter(name, adapter) {
    if (this.#closed) return this.#closedResult()
    try {
      this.#registry.register(name, adapter)
      return { ok: true, name }
    } catch (error) {
      return { ok: false, error_code: 'ADAPTER_REGISTRATION_FAILED', error: safeMessage(error, this.#storePath) }
    }
  }

  /** Wait for the current run of a workflow to settle, then return its status. */
  async waitFor(workflowId) {
    if (this.#closed) return this.#closedResult()
    let record
    try {
      record = this.#loadRecord(workflowId)
    } catch (error) {
      return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
    }
    if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
    if (record.runPromise) await record.runPromise
    return this.status({ workflowId })
  }

  async shutdown() {
    if (this.#shutdownPromise) return this.#shutdownPromise
    this.#closed = true
    const pending = []
    for (const record of this.#workflows.values()) {
      if (record.runPromise && !record.settled) {
        record.cancelRequested = true
        try {
          record.controller?.abort(new Error('ForgeService shutdown'))
        } catch { /* already aborted */ }
        pending.push(Promise.resolve(record.runPromise).catch(() => {}))
      }
    }
    this.#shutdownPromise = (async () => {
      if (pending.length > 0) await Promise.allSettled(pending)
      if (this.#ownsStore && this.#store !== null) {
        try {
          this.#store.close()
        } catch { /* keep shutdown idempotent */ }
        this.#store = null
      }
      this.#approvals.clear()
    })()
    return this.#shutdownPromise
  }
}
