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
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { ForgeStore } from '../core/durable-store.js'
import { planGoal, submitPlan, validatePlan } from './planner.js'
import { AdapterRegistry, approvalTaskDigest, createPolicyAuthorizer, runReadyTasks } from './runtime.js'
import { approvalDigest, decide, grantApproval, verifyApproval } from '../security/policy.js'
import { EvidenceLedger, VISIBILITIES } from '../evidence/ledger.js'
import { assessDrift, assessNeeds, createEvidenceBinding, normalizeNeeds, normalizeSpecRef } from '../evidence/needs.js'
import { importCraftEvidence } from '../evidence/craft-bridge.js'
import { realPath } from '../security/paths.js'
import { ProjectWorkspace } from '../storage/workspace.js'
import { KnowledgeBase } from '../knowledge/store.js'
import { renderDashboardHtml } from '../ui/dashboard.js'
import { prepareCraft } from '../engines/craft/prepare.js'
import { BuildWorkspace } from '../engines/craft/workspace.js'
import { ResourceScheduler, WorkspaceWriteLocks } from '../security/resources.js'
import { ProcessWorkspaceLocks } from '../security/process-locks.js'
import { ExecutionBudget } from '../security/execution-budget.js'

const EVIDENCE_GATED_STAGES = new Set(['spec', 'build', 'check', 'review', 'deliver'])

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''
const requestId = (value) => nonEmpty(value) ? value.trim() : randomUUID()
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
    ...(report.correlationId ? [`- correlationId: ${escapeCell(report.correlationId)}`] : []),
    `- cancelRequested: ${report.cancelRequested}`,
    '',
    '| task | stage | role | state | attempts |',
    '| --- | --- | --- | --- | --- |',
    ...report.tasks.map((task) => `| ${escapeCell(task.id)} | ${escapeCell(task.stage)} | ${escapeCell(task.role)} | ${escapeCell(task.state)} | ${task.attempts} |`),
    '',
    '> 编排报告仅反映已持久化任务状态；不替代独立验证、证据台账校验或产物审计。',
  ]
  if (report.evidence) {
    lines.push('', `Evidence records: ${report.evidence.total}`)
    if (Array.isArray(report.evidence.sources) && report.evidence.sources.length > 0) {
      lines.push('', '## Evidence sources', '', ...report.evidence.sources.map((source) => {
        const product = source.source?.product ?? 'unknown'
        const kind = source.kind ?? 'evidence'
        const limitations = (source.limitations ?? []).join('; ')
        return `- ${escapeCell(source.id)} [${escapeCell(source.status)}/${escapeCell(source.trustLevel)}] ${escapeCell(kind)} from ${escapeCell(product)} rev ${source.revision}${limitations ? ` — ${escapeCell(limitations)}` : ''}`
      }))
    }
  }
  if (report.spec) {
    lines.push('', `Spec binding: ${report.spec.stale ? 'stale' : 'current'} (${escapeCell(report.spec.bindingDigest)})`)
  }
  if (Array.isArray(report.verified) && report.verified.length > 0) {
    lines.push('', '## Verified', '', ...report.verified.map((item) =>
      `- ${escapeCell(item.taskId)} by ${escapeCell(item.verifier)} (${escapeCell((item.checks ?? []).join(', '))})`))
  }
  if (Array.isArray(report.unverified) && report.unverified.length > 0) {
    lines.push('', '## Unverified', '', ...report.unverified.map((item) =>
      `- ${escapeCell(item.taskId)}: ${escapeCell(item.reason)}`))
  }
  if (Array.isArray(report.failed) && report.failed.length > 0) {
    lines.push('', '## Failed or blocked', '', ...report.failed.map((item) =>
      `- ${escapeCell(item.taskId)} [${escapeCell(item.state)}] ${escapeCell(item.errorCode ?? item.errorClass ?? '')}`))
  }
  if (Array.isArray(report.residualRisks) && report.residualRisks.length > 0) {
    lines.push('', '## Residual risks', '', ...report.residualRisks.map((item) => `- [${item.source}] ${escapeCell(item.detail)}`))
  }
  return lines.join('\n')
}

export class ForgeService {
  #store = null
  #storePath
  #ownsStore
  #registry
  #selectAdapter
  #authorize
  #workflows = new Map()
  #closed = false
  #shutdownPromise = null
  #concurrency
  #timeoutMs
  #maxExecutions
  #maxAttempts
  #shouldRetry
  #independentVerify
  #importRoots = []
  #workspaceRoot = null
  #workspaceRequireAnchored = false
  #craftAuthorizer = null
  #artifactDirectory = null
  #scheduler
  #workspaceLocks
  #ownsWorkspaceLocks = false
  #executionBudget = null
  #estimateCostMicros
  #measureCostMicros
  #verifyCostUsage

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
    const maxConcurrentTasks = options.maxConcurrentTasks ?? 32
    this.#scheduler = options.scheduler ?? new ResourceScheduler({
      maxConcurrent: maxConcurrentTasks,
      maxPerProject: options.maxProjectTasks ??
        Math.min(32, Math.max(1, options.concurrency ?? 2), maxConcurrentTasks),
    })
    if (typeof this.#scheduler?.acquire !== 'function' || typeof this.#scheduler?.snapshot !== 'function') {
      throw new Error('scheduler must expose acquire() and snapshot()')
    }
    if (options.workspaceLocks !== undefined && options.workspaceLockDbPath !== undefined) {
      throw new Error('Specify either workspaceLocks or workspaceLockDbPath, not both')
    }
    if (options.workspaceLockDbPath !== undefined) {
      if (!nonEmpty(options.workspaceLockDbPath)) throw new Error('Invalid workspaceLockDbPath')
      mkdirSync(dirname(resolve(options.workspaceLockDbPath)), { recursive: true })
      this.#workspaceLocks = new ProcessWorkspaceLocks(resolve(options.workspaceLockDbPath))
      this.#ownsWorkspaceLocks = true
    } else this.#workspaceLocks = options.workspaceLocks ?? new WorkspaceWriteLocks()
    if (typeof this.#workspaceLocks?.acquire !== 'function' ||
        typeof this.#workspaceLocks?.snapshot !== 'function') {
      throw new Error('workspaceLocks must expose acquire() and snapshot()')
    }
    this.#shouldRetry = options.shouldRetry
    this.#independentVerify = options.independentVerify
    const importRoots = options.importRoots ?? [process.cwd()]
    if (!Array.isArray(importRoots) || importRoots.length === 0 || importRoots.some((root) => !nonEmpty(root))) {
      throw new Error('importRoots must be a non-empty array of paths')
    }
    this.#importRoots = importRoots.map((root) => resolve(root))
    if (options.workspaceRoot !== undefined) {
      if (!nonEmpty(options.workspaceRoot)) throw new Error('workspaceRoot must be a non-empty path')
      this.#workspaceRoot = resolve(options.workspaceRoot)
    }
    if (options.workspaceRequireAnchored !== undefined && typeof options.workspaceRequireAnchored !== 'boolean') {
      throw new Error('workspaceRequireAnchored must be a boolean')
    }
    this.#workspaceRequireAnchored = options.workspaceRequireAnchored === true
    if (options.craftAuthorizer !== undefined) {
      if (typeof options.craftAuthorizer !== 'function') throw new Error('craftAuthorizer must be a function')
      this.#craftAuthorizer = options.craftAuthorizer
    }
    if (options.artifactDirectory !== undefined) {
      if (!nonEmpty(options.artifactDirectory)) throw new Error('artifactDirectory must be a non-empty path')
      this.#artifactDirectory = resolve(options.artifactDirectory)
    } else if (this.#workspaceRoot !== null) {
      this.#artifactDirectory = join(this.#workspaceRoot, 'artifacts')
    } else if (this.#storePath !== ':memory:') {
      this.#artifactDirectory = join(dirname(this.#storePath), 'forge-data', 'artifacts')
    }
    if (typeof this.#shouldRetry !== 'undefined' && typeof this.#shouldRetry !== 'function') {
      throw new Error('shouldRetry must be a function when provided')
    }
    if (typeof this.#independentVerify !== 'undefined' && typeof this.#independentVerify !== 'function') {
      throw new Error('independentVerify must be a function when provided')
    }
    if (options.adapters !== undefined) {
      const entries = options.adapters instanceof Map ? options.adapters.entries() : Object.entries(options.adapters)
      for (const [name, adapter] of entries) this.#registry.register(name, adapter)
    }
    if (options.budgetDbPath !== undefined || options.budgetLimitMicros !== undefined ||
        options.estimateCostMicros !== undefined || options.measureCostMicros !== undefined ||
        options.budgetUnit !== undefined || options.verifyCostUsage !== undefined) {
      if (!nonEmpty(options.budgetDbPath) || !Number.isSafeInteger(options.budgetLimitMicros) ||
          options.budgetLimitMicros < 0 || options.budgetLimitMicros > 1_000_000_000_000 ||
          typeof options.estimateCostMicros !== 'function' ||
          (options.verifyCostUsage !== undefined && (typeof options.verifyCostUsage !== 'function' || options.measureCostMicros === undefined)) ||
          (options.measureCostMicros !== undefined && (typeof options.measureCostMicros !== 'function' ||
            typeof options.verifyCostUsage !== 'function' || !options.budgetUnit || options.budgetUnit === 'unspecified'))) {
        throw new Error('Budget requires a database path, limit and cost estimator')
      }
      mkdirSync(dirname(resolve(options.budgetDbPath)), { recursive: true })
      this.#executionBudget = new ExecutionBudget(resolve(options.budgetDbPath), {
        limitMicros: options.budgetLimitMicros, unit: options.budgetUnit,
      })
      this.#estimateCostMicros = options.estimateCostMicros
      this.#measureCostMicros = options.measureCostMicros
      this.#verifyCostUsage = options.verifyCostUsage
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
      this.#store = new ForgeStore(this.#storePath,
        this.#artifactDirectory !== null ? { artifactDirectory: this.#artifactDirectory } : {})
    }
    return this.#store
  }

  #recoverProject(store, project, meta = {}) {
    const expired = store.recoverExpired(project)
    let checkpoint = null
    try { checkpoint = store.latestCheckpoint(project) } catch (error) {
      return { expired, checkpoint: { status: 'failed', error: safeMessage(error, this.#storePath) } }
    }
    if (!checkpoint) return { expired, checkpoint: null }
    try {
      const restored = store.restoreCheckpoint(project, checkpoint.id, meta)
      if (restored.restoredTasks > 0 || restored.restoredDependencies > 0) {
        const fresh = store.checkpoint(project, meta)
        return {
          expired,
          checkpoint: {
            id: fresh.id, previousId: checkpoint.id, status: 'restored',
            restoredTasks: restored.restoredTasks, restoredDependencies: restored.restoredDependencies,
            skippedRunning: restored.skippedRunning,
          },
        }
      }
      return {
        expired,
        checkpoint: {
          id: checkpoint.id, status: 'current',
          restoredTasks: 0, restoredDependencies: 0, skippedRunning: restored.skippedRunning,
        },
      }
    } catch (error) {
      const message = safeMessage(error, this.#storePath)
      return {
        expired,
        checkpoint: {
          id: checkpoint.id, status: /stale/i.test(message) ? 'stale' : 'failed', error: message,
        },
      }
    }
  }

  #findApproval(scope) {
    const digest = approvalDigest('adapter.execute', scope)
    const project = typeof scope?.project === 'string' ? scope.project : null
    if (project === null) return null
    let consumed
    try { consumed = this.#ensureStore().consumeApproval(project, digest, Date.now()) }
    catch { return null }
    if (!consumed.ok) return null
    const verdict = verifyApproval(consumed.approval, { action: 'adapter.execute', scope }, Date.now())
    return verdict.ok ? consumed.approval : null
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
      craftContract: null,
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
    return {
      ...planned, ...task, role: planned.role, stage: planned.stage, title: planned.title, dependencies: planned.dependencies,
      ...(record.plan.evidenceBinding ? { evidenceBindingDigest: record.plan.evidenceBinding.digest } : {}),
      ...(record.plan.evidenceBinding
        ? { evidenceIds: Object.keys(record.plan.evidenceBinding.evidence ?? {}).sort() } : {}),
      ...(record.plan.specRef ? { specRef: record.plan.specRef } : {}),
      workflowId: record.workflowId,
      acceptance: Array.isArray(record.plan.acceptance) ? [...record.plan.acceptance] : [],
      planRevision: record.plan.revision ?? 1,
      ...(nonEmpty(record.plan.correlationId) ? { correlationId: record.plan.correlationId } : {}),
    }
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
      BLOCKED: 0,
      CANCEL_REQUESTED: 0,
      TIMED_OUT: 0,
      RETRY_WAIT: 0,
      NEEDS_REPLAN: 0,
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
        verification: row?.taskState?.verification ?? null,
        ...(row?.taskState?.lastErrorClass ? { lastErrorClass: row.taskState.lastErrorClass } : {}),
        ...(row?.taskState?.errorCode ? { errorCode: row.taskState.errorCode } : {}),
        ...(row?.taskState?.lastError ? { lastError: row.taskState.lastError } : {}),
        ...(row?.taskState?.replanReason ? { replanReason: row.taskState.replanReason } : {}),
        ...(Array.isArray(row?.taskState?.blockedBy) ? { blockedBy: [...row.taskState.blockedBy] } : {}),
        ...(row?.taskState?.uncertain === true ? { uncertain: true } : {}),
        ...(row?.taskState?.inputs ? { inputs: row.taskState.inputs } : {}),
        ...(Array.isArray(row?.taskState?.collectedArtifacts)
          ? { collectedArtifacts: row.taskState.collectedArtifacts } : {}),
      }
    })
    const active = Boolean(record.runPromise && !record.settled)
    let status
    if (active) status = record.cancelRequested ? 'cancel_requested' : 'running'
    else if ((counts.RUNNING ?? 0) > 0 || (counts.CANCEL_REQUESTED ?? 0) > 0) {
      status = record.cancelRequested ? 'cancel_requested' : 'running'
    } else if ((counts.NEEDS_REPLAN ?? 0) > 0) status = 'needs_replan'
    else if ((counts.BLOCKED ?? 0) > 0) status = 'blocked'
    else if ((counts.FAILED ?? 0) > 0 || (counts.TIMED_OUT ?? 0) > 0) status = 'failed'
    else if ((counts.PAUSED ?? 0) > 0) status = 'paused'
    else if (tasks.length > 0 && (counts.SUCCEEDED ?? 0) === tasks.length) status = 'completed'
    else if (record.cancelRequested) status = 'cancel_requested'
    else if ((counts.CANCELLED ?? 0) > 0 && (counts.CANCELLED ?? 0) + (counts.SUCCEEDED ?? 0) === tasks.length) status = 'cancelled'
    else if ((counts.RETRY_WAIT ?? 0) > 0) status = 'retry_wait'
    else if (record.started || (counts.SUCCEEDED ?? 0) > 0 || (counts.PAUSED ?? 0) > 0 ||
      (counts.CANCELLED ?? 0) > 0) status = 'incomplete'
    else status = 'planned'
    return {
      workflowId: record.workflowId,
      planId: record.planId,
      projectId: record.project,
      mode: record.plan.mode,
      goal: record.plan.goal,
      revision: record.plan.revision ?? 1,
      ...(record.plan.supersedes ? { supersedes: record.plan.supersedes } : {}),
      ...(record.plan.replanReason ? { replanReason: record.plan.replanReason } : {}),
      ...(record.plan.specRef ? { specRef: record.plan.specRef } : {}),
      ...(record.plan.evidenceBinding ? { evidenceBindingDigest: record.plan.evidenceBinding.digest } : {}),
      ...(nonEmpty(record.plan.correlationId) ? { correlationId: record.plan.correlationId } : {}),
      status,
      active,
      cancelRequested: record.cancelRequested,
      taskCount: tasks.length,
      counts,
      ...(record.error ? { error: record.error } : {}),
      ...(record.checkpointError ? { checkpointError: record.checkpointError } : {}),
      tasks,
    }
  }

  /** Create, validate and persist a plan. Writes plan, tasks and workflow metadata. */
  async plan(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const correlationId = requestId(options?.correlationId)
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
    if (input.replanOf !== undefined && !nonEmpty(input.replanOf)) errors.push('replanOf must be a non-empty string when provided')
    if (input.replanReason !== undefined && !nonEmpty(input.replanReason)) errors.push('replanReason must be a non-empty string when provided')
    if (input.replanReason !== undefined && input.replanOf === undefined) errors.push('replanReason requires replanOf')
    let requiredEvidence = []
    if (input.requiredEvidence !== undefined) {
      try { requiredEvidence = normalizeNeeds(input.requiredEvidence) }
      catch (error) { errors.push(safeMessage(error, this.#storePath)) }
    }
    let specRef = null
    if (input.specRef !== undefined) {
      try { specRef = normalizeSpecRef(input.specRef) }
      catch (error) { errors.push(safeMessage(error, this.#storePath)) }
    }
    let craftInput = null
    if (input.craft !== undefined) {
      if (!isObject(input.craft)) errors.push('craft must be an object when provided')
      else {
        const craft = input.craft
        if (!['clean-room', 'deep'].includes(craft.mode)) errors.push('craft.mode must be clean-room or deep')
        if (!Array.isArray(craft.rules) || craft.rules.length === 0) errors.push('craft.rules must be a non-empty array')
        if (!isObject(craft.requirements)) errors.push('craft.requirements must be an object')
        if (!isObject(craft.plan)) errors.push('craft.plan must be an object')
        if (!nonEmpty(craft.specText)) errors.push('craft.specText must be a non-empty string')
        if (craft.authorization !== undefined) errors.push('craft.authorization cannot be supplied through plan input')
        if (errors.length === 0) {
          craftInput = {
            mode: craft.mode, rules: craft.rules, requirements: craft.requirements,
            plan: craft.plan, specText: craft.specText,
          }
        }
      }
    }
    if (errors.length > 0) return invalidArguments(errors)

    const policy = decide({ action: 'workflow.plan', capability: 'WRITE', scope: { projectId: input.projectId ?? null } })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }

    try {
      const store = this.#ensureStore()
      let previous = null
      if (input.replanOf !== undefined) {
        previous = this.#loadRecord(input.replanOf.trim())
        if (!previous) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Previous workflow not found' }
        if (input.projectName !== undefined) {
          return invalidArguments(['projectName cannot be used together with replanOf'])
        }
        if (input.projectId !== undefined && input.projectId !== previous.project) {
          return invalidArguments(['projectId must match the replanOf workflow project'])
        }
      }
      // Validate and build the plan before touching durable state, so a
      // rejected plan leaves neither a project row nor a plan artifact.
      const plan = planGoal({
        goal: input.goal,
        mode: input.mode,
        constraints: input.constraints ?? [],
        acceptance: input.acceptance,
        maxTasks: input.maxTasks ?? 20,
        requiredEvidence,
      })
      plan.maxAttempts = this.#maxAttempts
      plan.correlationId = correlationId
      if (craftInput !== null) plan.craft = craftInput
      if (specRef) plan.specRef = specRef
      if (previous) {
        plan.revision = (previous.plan.revision ?? 1) + 1
        plan.supersedes = previous.plan.id
        plan.replanReason = nonEmpty(input.replanReason) ? input.replanReason.trim() : 'Replanned from previous workflow'
        plan.previousWorkflowId = previous.workflowId
      }
      let project
      if (previous) {
        project = previous.project
      } else if (input.projectId !== undefined) {
        const existing = store.getProject(input.projectId)
        if (!existing) return { ok: false, error_code: 'PROJECT_NOT_FOUND', error: 'Project not found' }
        project = existing.id
      } else {
        const name = nonEmpty(input.projectName) ? input.projectName.trim() : `forge: ${input.goal.trim().slice(0, 120)}`
        project = store.createProject(name, undefined, { correlationId })
      }
      plan.evidenceBinding = createEvidenceBinding({
        project, planId: plan.id, ledger: new EvidenceLedger(store), specRef,
      })
      if (this.#workspaceRoot !== null) {
        try {
          await new ProjectWorkspace(this.#workspaceRoot, project, { requireAnchored: this.#workspaceRequireAnchored }).initialize({
            name: store.getProject(project)?.name ?? null,
            planMode: plan.mode,
            workflowId: plan.id,
            correlationId,
          })
        } catch (error) {
          return {
            ok: false, error_code: 'WORKSPACE_FAILED',
            error: safeMessage(error, this.#storePath),
          }
        }
      }
      const submitted = submitPlan(store, project, plan, { correlationId })
      if (previous) {
        store.event(previous.project, 'workflow.replanned', {
          fromWorkflowId: previous.workflowId,
          toWorkflowId: plan.id,
          revision: plan.revision,
          supersedes: plan.supersedes,
          reason: plan.replanReason,
        }, {
          workflowId: plan.id, actor: 'planner', reason: plan.replanReason, correlationId,
        })
      }
      store.recordWorkflow(project, {
        workflowId: plan.id,
        planId: plan.id,
        planHash: submitted.planHash,
        mode: plan.mode,
        taskCount: submitted.taskCount,
        revision: plan.revision ?? 1,
        ...(plan.supersedes ? { supersedes: plan.supersedes } : {}),
        ...(plan.replanReason ? { replanReason: plan.replanReason } : {}),
        ...(plan.previousWorkflowId ? { previousWorkflowId: plan.previousWorkflowId } : {}),
        ...(plan.specRef ? { specRef: plan.specRef } : {}),
        evidenceBindingDigest: plan.evidenceBinding.digest,
        correlationId,
      })
      this.#workflows.set(plan.id, this.#newRecord({
        workflowId: plan.id,
        planId: plan.id,
        project,
        plan,
        planHash: submitted.planHash,
      }))
      store.checkpoint(project, { correlationId, workflowId: plan.id })
      return {
        ok: true,
        workflowId: plan.id,
        planId: plan.id,
        planHash: submitted.planHash,
        projectId: project,
        mode: plan.mode,
        revision: plan.revision ?? 1,
        ...(plan.supersedes ? { supersedes: plan.supersedes } : {}),
        ...(plan.replanReason ? { replanReason: plan.replanReason } : {}),
        ...(plan.specRef ? { specRef: plan.specRef } : {}),
        evidenceBindingDigest: plan.evidenceBinding.digest,
        correlationId,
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

  async status(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const policy = decide({ action: 'workflow.read', capability: 'READ' })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    try {
      const record = this.#loadRecord(idInfo.id)
      if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
      let recovery = null
      if (!(record.runPromise && !record.settled)) {
        recovery = this.#recoverProject(this.#ensureStore(), record.project, {
          correlationId: record.plan.correlationId,
          workflowId: record.workflowId,
        })
      }
      return {
        ok: true, ...this.#summarize(record),
        requestCorrelationId,
        ...(recovery ? { recovery } : {}),
      }
    } catch (error) {
      return { ok: false, error_code: 'STATUS_FAILED', error: safeMessage(error, this.#storePath) }
    }
  }

  async run(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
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
        correlationId: record.plan.correlationId ?? null,
        requestCorrelationId,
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
    this.#recoverProject(store, record.project, {
      correlationId: record.plan.correlationId,
      workflowId: record.workflowId,
    })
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
        let buildWorkspace = null
        if (record.plan.craft && this.#workspaceRoot !== null) {
          const workspace = new ProjectWorkspace(this.#workspaceRoot, record.project, { requireAnchored: this.#workspaceRequireAnchored })
          await workspace.initialize({
            name: store.getProject(record.project)?.name ?? null,
            workflowId: record.workflowId,
            correlationId: record.plan.correlationId,
          })
          buildWorkspace = await new BuildWorkspace(
            join(workspace.root, 'build'), join(workspace.root, 'capture'), null, { requireAnchored: this.#workspaceRequireAnchored },
          ).initialize()
        }
        record.results = await runReadyTasks({
          store,
          project: record.project,
          registry: this.#registry,
          selectAdapter: (task) => this.#resolveAdapter(record, task),
          prepareTask: async (task) => {
            const enriched = this.#enrichTask(record, task)
            const ledger = new EvidenceLedger(store)
            if (EVIDENCE_GATED_STAGES.has(enriched.stage) && record.plan.evidenceBinding) {
              const drift = assessDrift({
                binding: record.plan.evidenceBinding, ledger, project: record.project,
              })
              if (drift.stale) {
                const error = new Error('Specification is stale: bound evidence changed, expired or is missing')
                error.code = 'SPEC_STALE'
                error.needsReplan = true
                error.drift = drift
                throw error
              }
            }
            const required = record.plan.requiredEvidence
            if (Array.isArray(required) && required.length > 0 && EVIDENCE_GATED_STAGES.has(enriched.stage)) {
              const assessment = assessNeeds({
                ledger, project: record.project, needs: required,
              })
              if (!assessment.ok) {
                const error = new Error(`Evidence insufficient: ${assessment.missing.map((item) => item.reason).join('; ')}`)
                error.code = 'EVIDENCE_INSUFFICIENT'
                error.needsReplan = true
                error.missing = assessment.missing
                throw error
              }
            }
            if (record.plan.craft && ['build', 'check', 'review', 'deliver'].includes(enriched.stage)) {
              if (!record.craftContract) {
                let authorization = null
                if (this.#craftAuthorizer !== null) {
                  try {
                    authorization = await this.#craftAuthorizer({
                      project: record.project, plan: record.plan, task: enriched,
                    }) ?? null
                  } catch { authorization = null }
                }
                let prepared
                try {
                  prepared = prepareCraft({
                    ledger, project: record.project,
                    mode: record.plan.craft.mode,
                    authorization,
                    rules: record.plan.craft.rules,
                    requirements: record.plan.craft.requirements,
                    plan: record.plan.craft.plan,
                    specText: record.plan.craft.specText,
                  })
                } catch (error) {
                  const failure = new Error(`Craft build contract rejected: ${safeMessage(error, this.#storePath)}`)
                  failure.code = 'CRAFT_PREPARATION_FAILED'
                  failure.needsReplan = true
                  throw failure
                }
                if (!prepared.ready) {
                  const failure = new Error('Craft preparation is not ready: requirements/spec/plan validation failed')
                  failure.code = 'CRAFT_PREPARATION_FAILED'
                  failure.needsReplan = true
                  failure.checks = prepared.checks
                  throw failure
                }
                const hash = store.putArtifact(record.project, JSON.stringify(prepared.contract), 'application/json', {
                  correlationId: record.plan.correlationId, workflowId: record.workflowId,
                })
                record.craftContract = { hash, contract: prepared.contract }
              }
              enriched.buildContractHash = record.craftContract.hash
              enriched.buildContract = record.craftContract.contract
            }
            return enriched
          },
          authorize: this.#authorize,
          concurrency: this.#concurrency,
          timeoutMs: this.#timeoutMs,
          signal: record.controller.signal,
          taskIds,
          maxExecutions: this.#maxExecutions,
          maxAttempts: this.#maxAttempts,
          shouldRetry: this.#shouldRetry,
          ...(this.#independentVerify !== undefined ? { independentVerify: this.#independentVerify } : {}),
          scheduler: this.#scheduler,
          workspaceLocks: this.#workspaceLocks,
          executionBudget: this.#executionBudget,
          estimateCostMicros: this.#estimateCostMicros,
          measureCostMicros: this.#measureCostMicros,
          verifyCostUsage: this.#verifyCostUsage,
          context: {
            parentAgent: record.parentAgent,
            getDependencyResults: (taskId) => store.getDependencyResults(record.project, taskId),
            ...(buildWorkspace !== null ? { buildWorkspace } : {}),
          },
          requestCorrelationId,
        })
      } catch (error) {
        record.error = safeMessage(error, this.#storePath)
      } finally {
        record.parentAgent = null
        record.settled = true
        try {
          store.checkpoint(record.project, {
            correlationId: record.plan.correlationId,
            workflowId: record.workflowId,
          })
          record.checkpointError = null
        } catch (error) {
          record.checkpointError = safeMessage(error, this.#storePath)
        }
      }
    })()
    return {
      ok: true,
      workflowId: record.workflowId,
      planId: record.planId,
      correlationId: record.plan.correlationId ?? null,
      requestCorrelationId,
      status: 'running',
      started: true,
    }
  }

  async cancel(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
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
        correlationId: record.plan.correlationId ?? null,
        requestCorrelationId,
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
      correlationId: record.plan.correlationId ?? null,
      requestCorrelationId,
      status: 'cancel_requested',
      cancelRequested: true,
      requested: true,
      terminated: false,
      note: 'Cancellation requested; actual task state must be read from forge_status',
    }
  }

  async approve(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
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
    let store
    try {
      store = this.#ensureStore()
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
      const scope = {
        project: record.project, taskId: planned.id,
        taskHash: approvalTaskDigest(this.#enrichTask(record, planned)), adapterName, attempt,
      }
      const granted = grantApproval({ action: 'adapter.execute', scope, actor: 'dsh-user', ttlMs })
      if (!granted.ok) {
        failures.push({ taskId: planned.id, error: granted.error })
        continue
      }
      try {
        store.saveApproval(record.project, granted.approval)
      } catch (error) {
        failures.push({ taskId: planned.id, error: safeMessage(error, this.#storePath) })
        continue
      }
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
      correlationId: record.plan.correlationId ?? null,
      requestCorrelationId,
      approved,
      approvedCount: approved.length,
      ...(failures.length > 0 ? { failures } : {}),
    }
  }

  async report(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const format = input.format ?? 'markdown'
    if (format !== 'json' && format !== 'markdown') return invalidArguments(['format must be json or markdown'])
    const policy = decide({ action: 'report.build', capability: 'READ' })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    let summary
    let planBinding = null
    let specRef = null
    try {
      const record = this.#loadRecord(idInfo.id)
      if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
      summary = this.#summarize(record)
      planBinding = record.plan.evidenceBinding ?? null
      specRef = record.plan.specRef ?? null
    } catch (error) {
      return { ok: false, error_code: 'REPORT_FAILED', error: safeMessage(error, this.#storePath) }
    }
    const report = {
      schema_version: '1.0',
      kind: 'forge.workflow.report',
      workflowId: summary.workflowId,
      planId: summary.planId,
      correlationId: summary.correlationId ?? null,
      goal: summary.goal,
      mode: summary.mode,
      revision: summary.revision ?? 1,
      ...(summary.supersedes ? { supersedes: summary.supersedes } : {}),
      status: summary.status,
      cancelRequested: summary.cancelRequested,
      generated_at: new Date().toISOString(),
      counts: summary.counts,
      tasks: summary.tasks,
      limitations: ['编排报告仅反映已持久化任务状态；不替代独立验证、证据台账校验或产物审计。'],
    }
    const verified = summary.tasks
      .filter((task) => task.state === 'SUCCEEDED' && task.verification?.independent === true)
      .map((task) => ({
        taskId: task.id, verifier: task.verification.verifier, checks: task.verification.checks ?? [],
      }))
    const unverified = summary.tasks
      .filter((task) => task.state === 'SUCCEEDED' && task.verification?.independent !== true)
      .map((task) => ({
        taskId: task.id,
        verifier: task.verification?.verifier ?? null,
        reason: 'No independent host verifier record was attached',
      }))
    report.verified = verified
    report.unverified = unverified
    report.failed = summary.tasks
      .filter((task) => ['FAILED', 'TIMED_OUT', 'BLOCKED', 'NEEDS_REPLAN'].includes(task.state))
      .map((task) => ({
        taskId: task.id, state: task.state,
        ...(task.errorCode ? { errorCode: task.errorCode } : {}),
        ...(task.lastErrorClass ? { errorClass: task.lastErrorClass } : {}),
        ...(task.lastError ? { message: task.lastError } : {}),
        ...(task.blockedBy ? { blockedBy: task.blockedBy } : {}),
      }))
    let specDrift = null
    try {
      const ledger = new EvidenceLedger(this.#ensureStore())
      const entries = ledger.list(summary.projectId, { limit: 5000 })
      const byStatus = {}, byTrustLevel = {}
      for (const entry of entries) {
        const status = entry.evidence.status
        const trust = entry.trustLevel
        byStatus[status] = (byStatus[status] ?? 0) + 1
        byTrustLevel[trust] = (byTrustLevel[trust] ?? 0) + 1
      }
      report.evidence = {
        total: entries.length, byStatus, byTrustLevel,
        ids: entries.map((entry) => entry.evidence.id),
        sources: entries.map((entry) => ({
          id: entry.evidence.id,
          kind: entry.evidence.evidence_type ?? entry.evidence.kind ?? null,
          status: entry.evidence.status,
          trustLevel: entry.trustLevel,
          source: entry.evidence.source ?? null,
          revision: entry.evidence.revision ?? 1,
          artifactHash: entry.artifactHash,
          visibility: entry.visibility,
          limitations: Array.isArray(entry.evidence.limitations) ? entry.evidence.limitations : [],
        })),
      }
      if (planBinding) {
        const drift = assessDrift({ binding: planBinding, ledger, project: summary.projectId })
        specDrift = drift
        report.spec = {
          specRef, bindingDigest: planBinding.digest, stale: drift.stale, drift,
        }
      }
      report.residualRisks = [
        ...entries.filter((entry) => entry.trustLevel === 'untrusted' ||
          ['UNKNOWN', 'INFERRED'].includes(entry.evidence.status)).map((entry) => ({
          source: 'evidence',
          detail: `${entry.evidence.id} is ${entry.evidence.status}/${entry.trustLevel}`,
          evidenceIds: [entry.evidence.id],
        })),
        ...summary.tasks.filter((task) => ['FAILED', 'TIMED_OUT', 'BLOCKED', 'NEEDS_REPLAN'].includes(task.state))
          .map((task) => ({ source: 'task', detail: `${task.id} is ${task.state}` })),
      ]
      if (unverified.length > 0) {
        report.residualRisks.push({
          source: 'verification',
          detail: `${unverified.length} succeeded task(s) lack an independent host verifier record`,
        })
      }
      if (specDrift?.stale) {
        report.residualRisks.push({
          source: 'spec',
          detail: 'Bound evidence changed, expired or is missing; the plan must be revised before build/check/delivery',
        })
      }
    } catch (error) {
      report.reportError = safeMessage(error, this.#storePath)
      report.limitations.push('证据账本或规格绑定读取失败：报告仅包含任务状态，不能视为证据完整。')
    }
    return {
      ok: true,
      workflowId: summary.workflowId,
      planId: summary.planId,
      correlationId: summary.correlationId ?? null,
      requestCorrelationId,
      format,
      report,
      ...(format === 'markdown' ? { rendered: renderWorkflowReport(report) } : {}),
    }
  }

  /** Evidence ledger operations for workflow-backed evidence loops. */
  async evidence(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const action = input.action
    if (!['append', 'list', 'search', 'retrieve', 'verify', 'revisions', 'import-craft'].includes(action)) {
      return invalidArguments(['action must be one of append, list, search, retrieve, verify, revisions, import-craft'])
    }
    let store
    try { store = this.#ensureStore() } catch (error) {
      return { ok: false, error_code: 'STORE_UNAVAILABLE', error: safeMessage(error, this.#storePath) }
    }
    let project
    let workflowId = null
    let correlationId = requestCorrelationId
    if (input.workflowId !== undefined || input.planId !== undefined) {
      const idInfo = readWorkflowId(input)
      if (idInfo.error) return invalidArguments([idInfo.error])
      let record
      try { record = this.#loadRecord(idInfo.id) } catch (error) {
        return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
      }
      if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
      project = record.project
      workflowId = record.workflowId
      correlationId = record.plan.correlationId ?? requestCorrelationId
    } else if (nonEmpty(input.projectId)) {
      if (!store.getProject(input.projectId)) return { ok: false, error_code: 'PROJECT_NOT_FOUND', error: 'Project not found' }
      project = input.projectId
    } else {
      return invalidArguments(['workflowId, planId or projectId is required'])
    }
    const ledger = new EvidenceLedger(store)
    const eventMeta = {
      correlationId,
      ...(workflowId ? { workflowId } : {}),
    }
    try {
      if (action === 'append') {
        const policy = decide({ action: 'evidence.record', capability: 'WRITE', scope: { projectId: project } })
        if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
        if (!isObject(input.evidence)) return invalidArguments(['evidence must be an object'])
        let artifactHash = input.artifactHash
        if (!nonEmpty(artifactHash)) {
          if (input.artifactContent === undefined) {
            return invalidArguments(['artifactHash or artifactContent is required'])
          }
          const content = typeof input.artifactContent === 'string'
            ? input.artifactContent : JSON.stringify(input.artifactContent)
          artifactHash = store.putArtifact(project, content,
            nonEmpty(input.mediaType) ? input.mediaType : 'application/octet-stream', eventMeta)
        }
        const visibility = input.visibility ?? 'internal-analysis'
        if (!VISIBILITIES.includes(visibility)) return invalidArguments(['invalid evidence visibility'])
        const entry = ledger.append(project, { ...input.evidence, project_id: project }, {
          visibility, artifactHash, ...eventMeta,
        })
        return { ok: true, evidence: entry, correlationId, requestCorrelationId }
      }
      if (action === 'verify') {
        const policy = decide({ action: 'evidence.record', capability: 'WRITE', scope: { projectId: project } })
        if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
        if (!nonEmpty(input.evidenceId) || !nonEmpty(input.supportingId) ||
            !nonEmpty(input.verifier) || !['confirmed', 'rejected'].includes(input.result)) {
          return invalidArguments(['evidenceId, supportingId, verifier and result(confirmed|rejected) are required'])
        }
        const id = ledger.verify(project, input.evidenceId, input.supportingId, input.verifier, input.result, eventMeta)
        return {
          ok: true, verificationId: id, evidence: ledger.get(project, input.evidenceId),
          correlationId, requestCorrelationId,
        }
      }
      if (action === 'import-craft') {
        const policy = decide({ action: 'evidence.record', capability: 'WRITE', scope: { projectId: project } })
        if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
        if (!nonEmpty(input.root)) return invalidArguments(['root is required for import-craft'])
        const rootReal = realPath(input.root)
        const allowed = this.#importRoots.some((allowedRoot) => {
          const rel = relative(realPath(allowedRoot), rootReal)
          return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
        })
        if (!allowed) {
          return {
            ok: false, error_code: 'IMPORT_ROOT_DENIED',
            error: 'Craft evidence root is outside the configured allowed import roots',
          }
        }
        const result = await importCraftEvidence({ project, root: rootReal, store, ledger, meta: eventMeta })
        return result.ok
          ? { ok: true, ...result, correlationId, requestCorrelationId }
          : { ok: false, error_code: 'CRAFT_EVIDENCE_IMPORT_FAILED', ...result, correlationId, requestCorrelationId }
      }
      const policy = decide({ action: 'evidence.read', capability: 'READ' })
      if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
      if (action === 'list') {
        if (input.limit !== undefined && (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 5000)) {
          return invalidArguments(['limit must be an integer between 1 and 5000'])
        }
        const items = ledger.list(project, {
          status: input.status, visibility: input.visibility, taskId: input.taskId, limit: input.limit ?? 1000,
        })
        return { ok: true, items, count: items.length, correlationId, requestCorrelationId }
      }
      if (action === 'search') {
        const items = ledger.search(project, input.query, {
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
          ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        })
        return { ok: true, items, count: items.length, correlationId, requestCorrelationId }
      }
      if (action === 'retrieve') {
        if (!nonEmpty(input.query)) return invalidArguments(['query is required for retrieve'])
        if (input.limit !== undefined && (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100)) {
          return invalidArguments(['limit must be an integer between 1 and 100 for retrieve'])
        }
        const result = await ledger.retrieve(project, input.query, {
          ...(input.limit !== undefined ? { limit: input.limit } : {}),
          ...(input.visibility !== undefined ? { visibility: [input.visibility] } : {}),
          includeGraph: input.includeGraph !== false,
        })
        return { ok: true, ...result, correlationId, requestCorrelationId }
      }
      if (!nonEmpty(input.evidenceId)) return invalidArguments(['evidenceId is required'])
      const items = ledger.revisions(project, input.evidenceId)
      return { ok: true, items, count: items.length, correlationId, requestCorrelationId }
    } catch (error) {
      return {
        ok: false, error_code: 'EVIDENCE_FAILED', error: safeMessage(error, this.#storePath),
        correlationId, requestCorrelationId,
      }
    }
  }

  /** Project knowledge base operations (append-only, revision, retrieval). */
  async knowledge(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const action = input.action
    if (!['append', 'get', 'list', 'search', 'retrieve', 'revisions'].includes(action)) {
      return invalidArguments(['action must be one of append, get, list, search, retrieve, revisions'])
    }
    let store
    try { store = this.#ensureStore() } catch (error) {
      return { ok: false, error_code: 'STORE_UNAVAILABLE', error: safeMessage(error, this.#storePath) }
    }
    let project, workflowId = null, correlationId = requestCorrelationId
    if (input.workflowId !== undefined || input.planId !== undefined) {
      const idInfo = readWorkflowId(input)
      if (idInfo.error) return invalidArguments([idInfo.error])
      let record
      try { record = this.#loadRecord(idInfo.id) } catch (error) {
        return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
      }
      if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
      project = record.project
      workflowId = record.workflowId
      correlationId = record.plan.correlationId ?? requestCorrelationId
    } else if (nonEmpty(input.projectId)) {
      if (!store.getProject(input.projectId)) return { ok: false, error_code: 'PROJECT_NOT_FOUND', error: 'Project not found' }
      project = input.projectId
    } else {
      return invalidArguments(['workflowId, planId or projectId is required'])
    }
    const kb = new KnowledgeBase(store)
    const meta = { correlationId, ...(workflowId ? { workflowId } : {}) }
    try {
      if (action === 'append') {
        const policy = decide({ action: 'knowledge.record', capability: 'WRITE', scope: { projectId: project } })
        if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
        if (!isObject(input.knowledge)) return invalidArguments(['knowledge must be an object'])
        const item = kb.append(project, input.knowledge, meta)
        return { ok: true, item, correlationId, requestCorrelationId }
      }
      const policy = decide({ action: 'knowledge.read', capability: 'READ' })
      if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
      if (action === 'get') {
        if (!nonEmpty(input.knowledgeId)) return invalidArguments(['knowledgeId is required'])
        return { ok: true, item: kb.get(project, input.knowledgeId), correlationId, requestCorrelationId }
      }
      if (action === 'revisions') {
        if (!nonEmpty(input.knowledgeId)) return invalidArguments(['knowledgeId is required'])
        const items = kb.revisions(project, input.knowledgeId)
        return { ok: true, items, count: items.length, correlationId, requestCorrelationId }
      }
      if (action === 'list') {
        if (input.limit !== undefined && (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 5000)) {
          return invalidArguments(['limit must be an integer between 1 and 5000'])
        }
        const items = kb.list(project, {
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.tag !== undefined ? { tag: input.tag } : {}),
          limit: input.limit ?? 1000,
        })
        return { ok: true, items, count: items.length, correlationId, requestCorrelationId }
      }
      if (!nonEmpty(input.query)) return invalidArguments(['query is required'])
      if (input.limit !== undefined && (!Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 100)) {
        return invalidArguments(['limit must be an integer between 1 and 100'])
      }
      const result = await kb.retrieve(project, input.query, {
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
        includeGraph: action === 'retrieve' && input.includeGraph !== false,
      })
      return { ok: true, ...result, correlationId, requestCorrelationId }
    } catch (error) {
      return {
        ok: false, error_code: 'KNOWLEDGE_FAILED', error: safeMessage(error, this.#storePath),
        correlationId, requestCorrelationId,
      }
    }
  }

  /** Offline read-only HTML dashboard for one workflow (no server, no scripts). */
  async dashboard(input = {}, options = {}) {
    if (this.#closed) return this.#closedResult()
    const requestCorrelationId = requestId(options?.correlationId)
    if (!isObject(input)) return invalidArguments(['input must be an object'])
    const idInfo = readWorkflowId(input)
    if (idInfo.error) return invalidArguments([idInfo.error])
    const policy = decide({ action: 'report.build', capability: 'READ' })
    if (policy.decision !== 'ALLOW') return { ok: false, error_code: policy.reason_code, decision: policy }
    let record
    try { record = this.#loadRecord(idInfo.id) } catch (error) {
      return { ok: false, error_code: 'WORKFLOW_LOAD_FAILED', error: safeMessage(error, this.#storePath) }
    }
    if (!record) return { ok: false, error_code: 'WORKFLOW_NOT_FOUND', error: 'Workflow not found' }
    try {
      const summary = this.#summarize(record)
      const reportResult = await this.report({ workflowId: record.workflowId, format: 'json' }, {
        correlationId: requestCorrelationId,
      })
      if (!reportResult.ok) return reportResult
      const store = this.#ensureStore()
      const evidence = new EvidenceLedger(store).list(record.project, { limit: 5000 })
      const knowledge = new KnowledgeBase(store).list(record.project, { limit: 5000 })
      const html = renderDashboardHtml({
        title: `Forge workflow ${record.workflowId}`,
        workflow: summary,
        report: reportResult.report,
        evidence,
        knowledge,
        generatedAt: new Date().toISOString(),
      })
      return {
        ok: true, workflowId: record.workflowId, planId: record.planId,
        correlationId: summary.correlationId ?? null, requestCorrelationId,
        html, bytes: Buffer.byteLength(html, 'utf8'),
      }
    } catch (error) {
      return { ok: false, error_code: 'DASHBOARD_FAILED', error: safeMessage(error, this.#storePath) }
    }
  }

  /** Current in-process resource quota and workspace write-lock state. */
  resources() {
    return {
      concurrency: this.#concurrency,
      timeoutMs: this.#timeoutMs,
      maxExecutions: this.#maxExecutions,
      maxAttempts: this.#maxAttempts,
      scheduler: this.#scheduler.snapshot(),
      workspaceLocks: this.#workspaceLocks.snapshot(),
      scope: 'process',
    }
  }

  registerAdapter(name, adapter) {
    if (this.#closed) return this.#closedResult()
    try {
      this.#registry.register(name, adapter)
      if (this.#store !== null) {
        for (const project of this.#auditProjects()) {
          try {
            this.#store.event(project, 'adapter.registered', {
              name,
              version: typeof adapter.version === 'string' ? adapter.version : null,
              capabilities: typeof adapter.describeCapabilities === 'function' ? adapter.describeCapabilities() : null,
            }, { actor: 'host' })
          } catch { /* registry remains authoritative if audit cannot be written */ }
        }
      }
      return { ok: true, name }
    } catch (error) {
      return { ok: false, error_code: 'ADAPTER_REGISTRATION_FAILED', error: safeMessage(error, this.#storePath) }
    }
  }

  unregisterAdapter(name) {
    if (this.#closed) return this.#closedResult()
    if (!nonEmpty(name)) return invalidArguments(['adapter name is required'])
    if (!this.#registry.unregister(name)) {
      return { ok: false, error_code: 'ADAPTER_NOT_FOUND', error: 'Adapter is not registered' }
    }
    if (this.#store !== null) {
      for (const project of this.#auditProjects()) {
        try { this.#store.event(project, 'adapter.unregistered', { name }, { actor: 'host' }) }
        catch { /* registry removal already took effect */ }
      }
    }
    return { ok: true, name }
  }

  #auditProjects() {
    const projects = new Set([...this.#workflows.values()].map((record) => record.project))
    try {
      for (const project of this.#store.listProjects()) projects.add(project.id)
    } catch { /* keep in-memory projects */ }
    return projects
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
      let adapters = []
      let projects = new Set([...this.#workflows.values()].map((record) => record.project))
      if (this.#store !== null) {
        try {
          for (const project of this.#store.listProjects()) projects.add(project.id)
        } catch { /* keep the in-memory project set */ }
      }
      const shutdownAudit = async (entry) => {
        if (this.#store === null) return
        let firstError = null
        for (const project of projects) {
          try { this.#store.event(project, 'adapter.shutdown', entry, { actor: 'host' }) }
          catch (error) { firstError ??= error }
        }
        if (firstError !== null) throw firstError
      }
      try { adapters = await this.#registry.shutdownAll({ audit: shutdownAudit }) }
      catch { adapters = [{ name: '*', status: 'failed' }] }
      if (this.#ownsStore && this.#store !== null) {
        try {
          this.#store.close()
        } catch { /* keep shutdown idempotent */ }
        this.#store = null
      }
      if (this.#ownsWorkspaceLocks) this.#workspaceLocks.close()
      this.#executionBudget?.close()
      return { ok: true, adapters }
    })()
    return this.#shutdownPromise
  }
}
