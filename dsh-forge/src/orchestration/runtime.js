import { decide } from '../security/policy.js'
import { createHash } from 'node:crypto'
import { createArtifactContract } from '../core/artifact-contract.js'
import { validateJsonSchema } from '../adapters/schema-validate.js'
import { DEFAULT_WRITE_STAGES } from '../security/resources.js'

/** Stable digest of the task parameters an execution approval is bound to. */
export function approvalTaskDigest(task) {
  const stable = {
    id: task?.id,
    title: task?.title,
    stage: task?.stage,
    role: task?.role,
    dependencies: Array.isArray(task?.dependencies) ? [...task.dependencies].sort() : [],
    acceptance: Array.isArray(task?.acceptance) ? [...task.acceptance] : [],
    planRevision: Number.isSafeInteger(task?.planRevision) ? task.planRevision : 1,
    evidenceBindingDigest: task?.evidenceBindingDigest ?? null,
    specRef: task?.specRef ?? null,
  }
  return createHash('sha256').update(JSON.stringify(stable)).digest('hex')
}

/** Bind approval to the project, task content digest, adapter and attempt. The caller owns approval storage. */
export function createPolicyAuthorizer(findApproval = () => null) {
  return async ({ project, task, adapterName }) => {
    const scope = {
      project, taskId: task.id, taskHash: approvalTaskDigest(task), adapterName, attempt: task.attempt,
    }
    const approval = await findApproval(scope)
    return decide({
      action: 'adapter.execute', capability: 'EXECUTE', scope, approval, consumeApproval: true,
    }).decision === 'ALLOW'
  }
}

/** In-process executor for explicitly registered, trusted adapters. */
export class AdapterRegistry {
  #adapters = new Map()
  register(name, adapter) {
    if (typeof name !== 'string' || !name || this.#adapters.has(name) ||
        typeof adapter?.execute !== 'function' || typeof adapter?.verify !== 'function' ||
        (adapter.inputSchema !== undefined &&
          (adapter.inputSchema === null || typeof adapter.inputSchema !== 'object' || Array.isArray(adapter.inputSchema))) ||
        (adapter.outputSchema !== undefined &&
          (adapter.outputSchema === null || typeof adapter.outputSchema !== 'object' || Array.isArray(adapter.outputSchema))) ||
        (adapter.validateInput !== undefined && typeof adapter.validateInput !== 'function') ||
        (adapter.validateOutput !== undefined && typeof adapter.validateOutput !== 'function')) {
      throw new Error('Invalid or duplicate adapter')
    }
    this.#adapters.set(name, adapter)
  }
  /** Remove an adapter; a later selection of that name is denied as unregistered. */
  unregister(name) {
    if (typeof name !== 'string' || !name || !this.#adapters.has(name)) return false
    this.#adapters.delete(name)
    return true
  }
  get(name) {
    const adapter = this.#adapters.get(name)
    if (!adapter) throw new Error(`Unregistered adapter: ${name}`)
    return adapter
  }
  has(name) {
    return this.#adapters.has(name)
  }
  names() {
    return [...this.#adapters.keys()]
  }
  /** Shut down every registered adapter with a bounded, reportable cleanup. */
  async shutdownAll({ timeoutMs = 5000, context = {}, audit } = {}) {
    const report = []
    const emit = async (entry) => {
      if (typeof audit !== 'function') return
      try { await audit({ ...entry }) } catch (error) { entry.auditError = errorText(error) }
    }
    for (const [name, adapter] of this.#adapters) {
      if (typeof adapter.shutdown !== 'function') {
        const entry = { name, status: 'not-implemented' }
        report.push(entry)
        await emit(entry)
        continue
      }
      let timer
      try {
        const result = await Promise.race([
          Promise.resolve().then(() => adapter.shutdown(context)),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Adapter shutdown timed out')), timeoutMs)
            timer.unref?.()
          }),
        ])
        const entry = { name, status: 'ok', ...(result && typeof result === 'object' ? { result } : {}) }
        report.push(entry)
        await emit(entry)
      } catch (error) {
        const entry = { name, status: 'failed', error: errorText(error) }
        report.push(entry)
        await emit(entry)
      } finally {
        if (timer) clearTimeout(timer)
      }
    }
    return report
  }
}

const errorText = (error) => error instanceof Error ? error.message : String(error)
const withCode = (message, code) => Object.assign(new Error(message), { code })

async function validateAdapterInput(adapter, task, signal, executionContext) {
  if (adapter.inputSchema !== undefined) {
    const verdict = validateJsonSchema(adapter.inputSchema, task)
    if (!verdict.ok) {
      throw withCode(`Adapter input schema validation failed: ${verdict.errors.slice(0, 3).join('; ')}`, 'validation')
    }
  }
  if (typeof adapter.validateInput === 'function') {
    let verdict
    try { verdict = await adapter.validateInput(task, { signal, ...executionContext }) }
    catch { verdict = false }
    if (verdict !== true) throw withCode('Adapter input validation failed', 'validation')
  }
}

async function validateAdapterOutput(adapter, output, task, signal, executionContext) {
  if (adapter.outputSchema !== undefined) {
    const verdict = validateJsonSchema(adapter.outputSchema, output)
    if (!verdict.ok) {
      throw withCode(`Adapter output schema validation failed: ${verdict.errors.slice(0, 3).join('; ')}`, 'validation')
    }
  }
  if (typeof adapter.validateOutput === 'function') {
    let verdict
    try { verdict = await adapter.validateOutput(output, task, { signal, ...executionContext }) }
    catch { verdict = false }
    if (verdict !== true) throw withCode('Adapter output validation failed', 'validation')
  }
}

function errorClassOf(error) {
  const code = typeof error?.code === 'string' ? error.code.toLowerCase() : ''
  const message = errorText(error).toLowerCase()
  if (code === 'task_timeout' || message.includes('timed out') || message.includes('timeout')) return 'timeout'
  if (code === 'run_cancelled' || message.includes('aborted') || message.includes('cancelled')) return 'cancelled'
  if (code === 'authorization_denied' || message.includes('execution denied') || message.includes('approval')) return 'authorization_denied'
  if (code === 'verification_failed' || message.includes('verification failed')) return 'verification_failed'
  if (code) return code
  return 'execution'
}

const NO_AUTO_RETRY = new Set([
  'authorization_denied', 'verification_failed', 'policy', 'validation', 'cancelled', 'timeout',
  'needs_replan', 'evidence_insufficient', 'spec_stale', 'adapter_unavailable',
  'budget_exceeded', 'budget_overrun', 'budget_limit_mismatch', 'budget_duplicate', 'budget_adapter_unsupported',
  'budget_unit_mismatch', 'budget_usage_invalid',
  'role_permissions_unverified', 'role_preset_required', 'role_preset_unsupported',
])
const defaultRetryDelay = (_error, task) => Math.min(300000,
  1000 * 2 ** Math.max(0, task.attempt - 1)) + Math.floor(Math.random() * 250)

function cancellationSupported(adapter) {
  return typeof adapter?.cancel === 'function' && adapter.cancelSupported !== false
}

async function requestAdapterCancel(adapter, execution, reason, context, graceMs) {
  if (!cancellationSupported(adapter)) {
    return { supported: false, confirmed: false, reason: 'Adapter does not declare cancellation support' }
  }
  let timer
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => adapter.cancel(execution, reason, context)),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({
          supported: true, confirmed: false, reason: 'Cancellation confirmation timed out',
        }), graceMs)
        timer.unref?.()
      }),
    ])
    if (result === true || result?.confirmed === true) return { supported: true, confirmed: true }
    return {
      supported: true,
      confirmed: false,
      reason: typeof result?.reason === 'string' ? result.reason : 'Cancellation not confirmed',
    }
  } catch (error) {
    return { supported: true, confirmed: false, reason: errorText(error) }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function raceAbort(work, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason ?? withCode('Execution aborted', 'RUN_CANCELLED'))
  const controller = new AbortController()
  const aborted = new Promise((_, reject) => {
    const onAbort = () => reject(signal.reason ?? withCode('Execution aborted', 'RUN_CANCELLED'))
    signal?.addEventListener('abort', onAbort, { once: true })
    controller.signal.addEventListener('abort', () => signal?.removeEventListener('abort', onAbort), { once: true })
  })
  return Promise.race([Promise.resolve().then(work), aborted]).finally(() => controller.abort())
}

/**
 * Run ready tasks until none remain. Adapter selection is supplied by the caller.
 *
 * Adapters receive `{ signal, execution, context }`. The execution object carries
 * executionId, leaseId, fencingToken, idempotencyKey and correlationId. Optional
 * adapter hooks: cancel(execution, reason, context), shutdown(context).
 */
export async function runReadyTasks({ store, project, registry, selectAdapter, authorize, concurrency = 2,
  timeoutMs = 55000, signal, taskIds, maxExecutions = 1000, maxAttempts = 1, shouldRetry, context: baseContext,
  prepareTask, cancelGraceMs = 2000, independentVerify, retryDelayMs = defaultRetryDelay,
  requestCorrelationId = null, scheduler = null, workspaceLocks = null,
  executionBudget = null, estimateCostMicros, measureCostMicros, verifyCostUsage,
  writeStages = DEFAULT_WRITE_STAGES }) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 32) throw new Error('Invalid concurrency')
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) throw new Error('Invalid timeout')
  if (typeof authorize !== 'function') throw new Error('An authorization function is required')
  if (!Number.isSafeInteger(maxExecutions) || maxExecutions < 1 || maxExecutions > 100000 ||
      !Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 100 ||
      !Number.isSafeInteger(cancelGraceMs) || cancelGraceMs < 1 || cancelGraceMs > 60000 ||
      (shouldRetry !== undefined && typeof shouldRetry !== 'function')) throw new Error('Invalid execution budget')
  if (independentVerify !== undefined && typeof independentVerify !== 'function') {
    throw new Error('independentVerify must be a function')
  }
  if (!(typeof retryDelayMs === 'function' ||
      (Number.isSafeInteger(retryDelayMs) && retryDelayMs >= 0 && retryDelayMs <= 300000))) {
    throw new Error('retryDelayMs must be a function or an integer between 0 and 300000')
  }
  if (scheduler !== null && typeof scheduler?.acquire !== 'function') {
    throw new Error('scheduler must expose acquire()')
  }
  if (workspaceLocks !== null && typeof workspaceLocks?.acquire !== 'function') {
    throw new Error('workspaceLocks must expose acquire()')
  }
  if (executionBudget !== null && (typeof executionBudget?.reserve !== 'function' ||
      typeof executionBudget?.settle !== 'function' || typeof estimateCostMicros !== 'function')) {
    throw new Error('Execution budget requires reserve(), settle() and estimateCostMicros()')
  }
  if (measureCostMicros !== undefined && typeof measureCostMicros !== 'function') {
    throw new Error('measureCostMicros must be a function')
  }
  if (measureCostMicros !== undefined && (typeof verifyCostUsage !== 'function' ||
      typeof executionBudget?.settleUsage !== 'function' || !executionBudget.unit || executionBudget.unit === 'unspecified')) {
    throw new Error('Measured usage requires an explicit budget unit and trusted receipt verifier')
  }
  if (!Array.isArray(writeStages) || writeStages.some((stage) => typeof stage !== 'string' || !stage.trim())) {
    throw new Error('writeStages must be an array of stage names')
  }
  const writeStageSet = new Set(writeStages.map((stage) => stage.trim()))
  const results = []
  let executions = 0
  async function worker() {
    for (;;) {
      if (signal?.aborted || executions >= maxExecutions) return
      const task = store.claim(project, timeoutMs + 5000, taskIds, { maxAttempts })
      if (!task) {
        const next = store.nextRetryAt(project, taskIds)
        if (next === null || signal?.aborted || executions >= maxExecutions) return
        await new Promise((resolve) => {
          const wake = () => {
            clearTimeout(timer)
            signal?.removeEventListener('abort', wake)
            resolve()
          }
          const timer = setTimeout(wake, Math.min(300005, Math.max(1, next - Date.now() + 5)))
          signal?.addEventListener('abort', wake, { once: true })
          if (signal?.aborted) wake()
        })
        continue
      }
      executions++
      const controller = new AbortController()
      let timedOut = false
      const forwardAbort = () => controller.abort(
        signal.reason instanceof Error ? signal.reason : withCode('Run cancelled', 'RUN_CANCELLED'),
      )
      signal?.addEventListener('abort', forwardAbort, { once: true })
      if (signal?.aborted) forwardAbort()
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort(withCode('Execution timed out', 'TASK_TIMEOUT'))
      }, timeoutMs)
      const heartbeat = setInterval(() => {
        try { store.heartbeat(project, task.id, task.token, timeoutMs + 5000) }
        catch (error) { controller.abort(error) }
      }, Math.min(15000, Math.max(1000, Math.floor(timeoutMs / 2))))
      heartbeat.unref?.()
      const execution = {
        executionId: task.runId,
        leaseId: task.token,
        fencingToken: task.attempt,
        idempotencyKey: `${project}:${task.id}`,
        correlationId: task.correlationId ?? task.runId,
        ...(typeof requestCorrelationId === 'string' && requestCorrelationId !== ''
          ? { requestCorrelationId } : {}),
      }
      let authorized = false
      let adapter = null
      let verification = null
      let inputBinding = null
      let collectedArtifacts = null
      let adapterCapabilities = null
      let resourceLease = null
      let writeLease = null
      let lockLost = null
      let context = baseContext
      try {
        if (scheduler !== null) {
          resourceLease = await scheduler.acquire(project, { signal: controller.signal })
        }
        const adapterTask = typeof prepareTask === 'function'
          ? await raceAbort(() => prepareTask(task), controller.signal) : task
        if (workspaceLocks !== null && writeStageSet.has(adapterTask?.stage)) {
          writeLease = await workspaceLocks.acquire(project, { signal: controller.signal })
          if (Number.isSafeInteger(writeLease.fence)) execution.workspaceFence = writeLease.fence
          if (typeof writeLease.publishFile === 'function') {
            context = {
              ...(context ?? {}), workspaceLease: writeLease,
              ...(typeof context?.buildWorkspace?.withLease === 'function'
                ? { buildWorkspace: context.buildWorkspace.withLease(writeLease) } : {}),
            }
          }
          if (writeLease.signal) {
            lockLost = () => controller.abort(writeLease.signal.reason ?? new Error('Workspace lock lost'))
            writeLease.signal.addEventListener('abort', lockLost, { once: true })
            if (writeLease.signal.aborted) lockLost()
            controller.signal.throwIfAborted()
          }
        }
        inputBinding = {
          ...(typeof adapterTask.evidenceBindingDigest === 'string'
            ? { evidenceBindingDigest: adapterTask.evidenceBindingDigest } : {}),
          ...(adapterTask.specRef ? { specRef: adapterTask.specRef } : {}),
          ...(Number.isSafeInteger(adapterTask.planRevision) ? { planRevision: adapterTask.planRevision } : {}),
          ...(typeof adapterTask.buildContractHash === 'string'
            ? { buildContractHash: adapterTask.buildContractHash } : {}),
          ...(Array.isArray(adapterTask.evidenceIds)
            ? { evidenceIds: adapterTask.evidenceIds.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()) }
            : {}),
        }
        const adapterName = selectAdapter(adapterTask)
        adapter = registry.get(adapterName)
        adapterCapabilities = typeof adapter.describeCapabilities === 'function'
          ? adapter.describeCapabilities() : null
        if (typeof adapter.healthCheck === 'function') {
          const health = await raceAbort(() => adapter.healthCheck({
            task: adapterTask, execution, context: { ...(context ?? {}), execution },
          }), controller.signal)
          if (health?.available !== true) {
            throw withCode('Adapter health check failed', 'ADAPTER_UNAVAILABLE')
          }
        }
        await raceAbort(
          () => validateAdapterInput(adapter, adapterTask, controller.signal,
            { task: adapterTask, execution, context: { ...(context ?? {}), execution } }),
          controller.signal,
        )
        if (await raceAbort(
          () => authorize({ project, task: adapterTask, adapterName, execution }), controller.signal,
        ) !== true) {
          throw withCode('Execution denied', 'AUTHORIZATION_DENIED')
        }
        authorized = true
        if (controller.signal.aborted) throw controller.signal.reason
        let reservedCost = null
        if (executionBudget !== null) {
          if (adapter.enforcesCostLimit !== true) {
            throw withCode('Adapter does not enforce a cost limit', 'BUDGET_ADAPTER_UNSUPPORTED')
          }
          reservedCost = await raceAbort(() => estimateCostMicros({ project, task: adapterTask, execution, adapterName }), controller.signal)
          controller.signal.throwIfAborted()
          executionBudget.reserve(project, execution.executionId, reservedCost)
          execution.maxCostMicros = reservedCost
          execution.costUnit = executionBudget.unit
        }
        const execute = async () => {
          const output = await adapter.execute(adapterTask, {
            signal: controller.signal,
            context: { ...(context ?? {}), execution },
            execution,
          })
          if (executionBudget !== null) {
            controller.signal.throwIfAborted()
            let settlement
            if (measureCostMicros === undefined) {
              settlement = executionBudget.settle(project, execution.executionId, reservedCost)
            } else {
              const usage = await measureCostMicros({ project, task: adapterTask, execution, adapterName, output })
              const verified = await verifyCostUsage({ project, execution, adapterName, usage })
              controller.signal.throwIfAborted()
              if (verified !== true) throw withCode('Unverified provider usage', 'BUDGET_USAGE_INVALID')
              settlement = executionBudget.settleUsage(project, execution.executionId, usage)
            }
            if (settlement.overrun) throw withCode('Adapter exceeded its cost limit', 'BUDGET_OVERRUN')
          }
          await validateAdapterOutput(adapter, output, adapterTask, controller.signal,
            { task: adapterTask, execution, context: { ...(context ?? {}), execution } })
          const verdict = await adapter.verify(output, adapterTask, {
            signal: controller.signal,
            context: { ...(context ?? {}), execution },
            execution,
          })
          if (verdict !== true && !(verdict && verdict.ok === true)) {
            throw withCode('Artifact verification failed', 'VERIFICATION_FAILED')
          }
          verification = { verifier: adapterName, independent: false, checks: ['adapter-verify'] }
          if (independentVerify !== undefined) {
            const independent = await independentVerify({
              task: adapterTask, output, execution,
              context: { ...(context ?? {}), execution },
            })
            if (independent !== true && !(independent && independent.ok === true)) {
              throw withCode('Independent verification failed', 'VERIFICATION_FAILED')
            }
            verification = {
              verifier: typeof independent?.verifier === 'string' && independent.verifier.trim() !== ''
                ? independent.verifier.trim() : 'host-independent-verifier',
              independent: true,
              checks: Array.isArray(independent?.checks)
                ? independent.checks.filter((item) => typeof item === 'string').slice(0, 20)
                : [],
            }
          }
          if (adapterCapabilities?.collectArtifacts === true && typeof adapter.collectArtifacts !== 'function') {
            throw withCode('Adapter declares collectArtifacts but does not implement it', 'INVALID_CAPABILITIES')
          }
          if (typeof adapter.collectArtifacts === 'function' && adapterCapabilities?.collectArtifacts !== false) {
            const value = await adapter.collectArtifacts(execution.executionId, {
              task: adapterTask, context: { ...(context ?? {}), execution }, execution,
            })
            if (!Array.isArray(value)) throw withCode('Adapter collectArtifacts must return an array', 'INVALID_ARTIFACTS')
            collectedArtifacts = value
          }
          return output
        }
        const output = await raceAbort(execute, controller.signal)
        if (controller.signal.aborted) throw controller.signal.reason
        let artifactContent, artifactContract = null
        if (Object.keys(inputBinding).length > 0) {
          artifactContract = createArtifactContract({
            workflowId: typeof adapterTask.workflowId === 'string' && adapterTask.workflowId.trim() !== ''
              ? adapterTask.workflowId : (typeof context?.workflowId === 'string' ? context.workflowId : project),
            projectId: project,
            task: adapterTask,
            adapterName,
            inputs: inputBinding,
            output,
            collectedArtifacts: collectedArtifacts ?? [],
            verification,
          })
          artifactContent = JSON.stringify({
              schema_version: '1.0', kind: 'forge.task.output',
              ...(typeof execution.correlationId === 'string' ? { correlationId: execution.correlationId } : {}),
              inputs: inputBinding, artifact_contract: artifactContract, output,
            })
        } else {
          artifactContent = JSON.stringify(output)
        }
        const hash = store.complete(project, task.id, task.token, artifactContent, 'application/json', {
          verification,
          executionId: execution.executionId,
          ...(Object.keys(inputBinding).length > 0 ? { inputs: inputBinding } : {}),
          ...(artifactContract !== null ? { artifactContractDigest: artifactContract.digest } : {}),
          ...(collectedArtifacts !== null ? { additionalArtifacts: collectedArtifacts } : {}),
        })
        results.push({ id: task.id, state: 'succeeded', hash, verified: verification?.independent === true })
      } catch (error) {
        try {
          if (controller.signal.aborted && writeLease?.signal?.aborted) {
            const reason = controller.signal.reason
            const cancellation = await requestAdapterCancel(adapter, execution, reason, context, cancelGraceMs)
            store.pause(project, task.id, task.token, {
              uncertain: !cancellation.confirmed, cancelRequested: true, reason: errorText(reason),
            })
            results.push({ id: task.id, state: 'paused', cancelConfirmed: cancellation.confirmed })
          } else if (controller.signal.aborted && (signal?.aborted || timedOut)) {
            const reason = controller.signal.reason instanceof Error
              ? controller.signal.reason : new Error('Execution aborted')
            if (signal?.aborted) {
              // Cancellation: only an explicit adapter confirmation may produce CANCELLED.
              try { store.requestCancel(project, task.id, task.token, errorText(reason)) }
              catch { /* lease may already be invalid; the transition below reports it */ }
              const cancellation = await requestAdapterCancel(adapter, execution, reason, context, cancelGraceMs)
              if (cancellation.confirmed) {
                store.confirmCancel(project, task.id, task.token)
                results.push({ id: task.id, state: 'cancelled', cancelConfirmed: true })
              } else {
                store.pause(project, task.id, task.token, {
                  uncertain: true, cancelRequested: true, reason: errorText(reason),
                })
                results.push({ id: task.id, state: 'paused', cancelConfirmed: false })
              }
            } else {
              // Timeout: record TIMED_OUT; cancel is requested but never assumed successful.
              const cancellation = await requestAdapterCancel(adapter, execution, reason, context, cancelGraceMs)
              store.finish(project, task.id, task.token, false, null, {
                timedOut: true,
                executionId: execution.executionId,
                reason: errorText(reason),
                errorClass: 'timeout',
                cancelConfirmed: cancellation.confirmed,
                uncertain: !cancellation.confirmed,
              })
              results.push({ id: task.id, state: 'timed_out', cancelConfirmed: cancellation.confirmed })
            }
          } else {
            const code = typeof error?.code === 'string' ? error.code.toUpperCase() : ''
            if (error?.needsReplan === true || ['NEEDS_REPLAN', 'EVIDENCE_INSUFFICIENT', 'SPEC_STALE'].includes(code)) {
              store.needsReplan(project, task.id, task.token, {
                reason: errorText(error), errorCode: code || 'NEEDS_REPLAN',
                executionId: execution.executionId,
              })
              results.push({ id: task.id, state: 'needs_replan', error: errorText(error), errorClass: code.toLowerCase() })
            } else {
              const errorClass = errorClassOf(error)
              store.finish(project, task.id, task.token, false, null, {
                reason: errorText(error), errorClass, executionId: execution.executionId,
              })
              results.push({ id: task.id, state: 'failed', error: errorText(error), errorClass })
              let retry = false
              const idempotent = adapterCapabilities?.idempotency !== false && adapter?.idempotent !== false
              if (authorized && !controller.signal.aborted && task.attempt < maxAttempts && shouldRetry &&
                  idempotent && !NO_AUTO_RETRY.has(errorClass)) {
                try { retry = await shouldRetry(error, task) === true } catch { /* fail closed */ }
              }
              if (retry) {
                try {
                  let delayMs = typeof retryDelayMs === 'function'
                    ? await retryDelayMs(error, task) : retryDelayMs
                  if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 300000) delayMs = 0
                  store.requeue(project, task.id, maxAttempts, { delayMs })
                  results[results.length - 1] = {
                    id: task.id, state: 'retrying', error: errorText(error), delayMs,
                  }
                } catch (retryError) {
                  results.push({ id: task.id, state: 'uncommitted', error: errorText(retryError) })
                }
              }
            }
          }
        } catch (transitionError) {
          results.push({ id: task.id, state: 'uncommitted', error: errorText(transitionError) })
        }
      } finally {
        if (lockLost) writeLease.signal.removeEventListener('abort', lockLost)
        if (writeLease !== null) writeLease.release()
        if (resourceLease !== null) resourceLease.release()
        clearTimeout(timer)
        clearInterval(heartbeat)
        signal?.removeEventListener('abort', forwardAbort)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker))
  return results
}
