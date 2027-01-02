/**
 * PlanValidator for orchestration plans.
 *
 * Structural validation only: it never changes, drops or invents dependencies.
 * Callers must not persist a plan unless `validatePlan(plan).valid === true`.
 */

export const PLAN_ERROR_CODES = Object.freeze({
  DUPLICATE_TASK_ID: 'DUPLICATE_TASK_ID',
  MISSING_DEPENDENCY: 'MISSING_DEPENDENCY',
  SELF_DEPENDENCY: 'SELF_DEPENDENCY',
  CYCLE_DETECTED: 'CYCLE_DETECTED',
  INVALID_STAGE: 'INVALID_STAGE',
  UNREACHABLE_TASK: 'UNREACHABLE_TASK',
  INVALID_PLAN: 'INVALID_PLAN',
  INVALID_TASK: 'INVALID_TASK',
})

/** Stages produced by the deterministic planner for each mode. */
export const PLAN_STAGES = Object.freeze({
  rea: Object.freeze(['triage', 'map', 'dig', 'verify', 'deliver']),
  craft: Object.freeze(['requirements', 'study', 'spec', 'build', 'check', 'review', 'deliver']),
  hybrid: Object.freeze(['triage', 'map', 'dig', 'verify', 'spec', 'build', 'check', 'review', 'deliver']),
})

const ALL_STAGES = new Set(Object.values(PLAN_STAGES).flat())

/** Structured error thrown by planner/submission boundaries on invalid plans. */
export class PlanValidationError extends Error {
  constructor(errors, plan) {
    const list = Array.isArray(errors) ? errors : []
    const planId = plan && typeof plan === 'object' && typeof plan.id === 'string' && plan.id ? plan.id : undefined
    const summary = list.slice(0, 3)
      .map((error) => `${error.code}${error.taskId ? `[${error.taskId}]` : ''}: ${error.message}`)
      .join('; ')
    super(`Plan validation failed${planId ? ` for ${planId}` : ''}: ${summary || 'invalid plan'}`)
    this.name = 'PlanValidationError'
    this.category = 'INPUT'
    this.code = 'PLAN_VALIDATION_FAILED'
    this.retryable = false
    this.handling = '修正计划结构后重试'
    this.errors = list
    this.detail = { errors: list }
    this.validation = { valid: false, errors: list }
    if (planId !== undefined) this.planId = planId
  }

  toJSON() {
    return {
      name: this.name,
      code: this.code,
      ...(this.planId === undefined ? {} : { planId: this.planId }),
      errors: this.errors,
    }
  }
}

/**
 * Validate plan structure and dependencies.
 *
 * @param {object} plan Orchestration plan with `tasks: [{ id, stage, dependencies }]`.
 * @returns {{ valid: boolean, errors: Array<{code: string, taskId?: string, dependencyId?: string, message: string}>, topologicalOrder?: string[] }}
 */
export function validatePlan(plan) {
  const errors = []
  const fail = (code, message, extra = {}) => {
    errors.push({ code, message, ...extra })
  }

  if (plan === null || typeof plan !== 'object' || Array.isArray(plan)) {
    fail(PLAN_ERROR_CODES.INVALID_PLAN, 'Plan must be a non-null object')
    return { valid: false, errors }
  }
  if (!Array.isArray(plan.tasks) || plan.tasks.length === 0) {
    fail(PLAN_ERROR_CODES.INVALID_PLAN, 'plan.tasks must be a non-empty array')
    return { valid: false, errors }
  }

  const tasksById = new Map()
  const rawDependencies = new Map()
  const allowedStages = typeof plan.mode === 'string' && Object.hasOwn(PLAN_STAGES, plan.mode)
    ? new Set(PLAN_STAGES[plan.mode])
    : ALL_STAGES

  for (const [index, task] of plan.tasks.entries()) {
    if (task === null || typeof task !== 'object' || Array.isArray(task)) {
      fail(PLAN_ERROR_CODES.INVALID_TASK, `Task at index ${index} must be an object`)
      continue
    }
    if (typeof task.id !== 'string' || task.id.trim() === '') {
      fail(PLAN_ERROR_CODES.INVALID_TASK, `Task at index ${index} must have a non-empty string id`)
      continue
    }
    const taskId = task.id
    if (tasksById.has(taskId)) {
      fail(PLAN_ERROR_CODES.DUPLICATE_TASK_ID, `Duplicate task id: ${taskId}`, { taskId })
      continue
    }
    tasksById.set(taskId, task)

    if (typeof task.stage !== 'string' || !allowedStages.has(task.stage)) {
      fail(PLAN_ERROR_CODES.INVALID_STAGE,
        `Task ${taskId} has invalid stage ${JSON.stringify(task.stage)}${typeof plan.mode === 'string' ? ` for mode ${plan.mode}` : ''}`,
        { taskId })
    }

    if (task.dependencies === undefined) {
      rawDependencies.set(taskId, [])
      continue
    }
    if (!Array.isArray(task.dependencies)) {
      fail(PLAN_ERROR_CODES.INVALID_TASK, `Task ${taskId} dependencies must be an array`, { taskId })
      rawDependencies.set(taskId, [])
      continue
    }
    const seen = new Set()
    const deps = []
    for (const dep of task.dependencies) {
      if (typeof dep !== 'string' || dep.trim() === '') {
        fail(PLAN_ERROR_CODES.INVALID_TASK, `Task ${taskId} has a non-string or empty dependency: ${JSON.stringify(dep)}`, { taskId })
        continue
      }
      if (seen.has(dep)) {
        fail(PLAN_ERROR_CODES.INVALID_TASK, `Task ${taskId} lists dependency ${dep} more than once`, { taskId, dependencyId: dep })
        continue
      }
      seen.add(dep)
      deps.push(dep)
    }
    rawDependencies.set(taskId, deps)
  }

  // Resolve dependency references. Self dependencies and missing nodes never
  // become graph edges; they are reported as their own structured errors.
  const graphDeps = new Map()
  for (const [taskId, deps] of rawDependencies) {
    const clean = []
    for (const dep of deps) {
      if (dep === taskId) {
        fail(PLAN_ERROR_CODES.SELF_DEPENDENCY, `Task ${taskId} cannot depend on itself`, { taskId, dependencyId: dep })
        continue
      }
      if (!tasksById.has(dep)) {
        fail(PLAN_ERROR_CODES.MISSING_DEPENDENCY, `Task ${taskId} depends on missing task ${dep}`, { taskId, dependencyId: dep })
        continue
      }
      clean.push(dep)
    }
    graphDeps.set(taskId, clean)
  }

  const ids = [...tasksById.keys()]
  const orderIndex = new Map(ids.map((id, index) => [id, index]))
  const indegree = new Map(ids.map((id) => [id, 0]))
  const dependents = new Map(ids.map((id) => [id, []]))
  for (const id of ids) {
    for (const dep of graphDeps.get(id)) {
      indegree.set(id, indegree.get(id) + 1)
      dependents.get(dep).push(id)
    }
  }

  // Kahn topological sort; ties follow original task order for determinism.
  const ready = ids.filter((id) => indegree.get(id) === 0)
  const topologicalOrder = []
  while (ready.length > 0) {
    ready.sort((a, b) => orderIndex.get(a) - orderIndex.get(b))
    const id = ready.shift()
    topologicalOrder.push(id)
    for (const next of dependents.get(id)) {
      indegree.set(next, indegree.get(next) - 1)
      if (indegree.get(next) === 0) ready.push(next)
    }
  }

  if (topologicalOrder.length !== ids.length) {
    // Find concrete cycles for diagnostics. Remaining nodes (cycles and any
    // downstream tasks that can never become ready) are also unreachable.
    const color = new Map()
    const stack = []
    const visit = (id) => {
      color.set(id, 1)
      stack.push(id)
      for (const dep of graphDeps.get(id)) {
        const current = color.get(dep) ?? 0
        if (current === 0) visit(dep)
        else if (current === 1) {
          const start = stack.indexOf(dep)
          const cycle = [...stack.slice(start), dep]
          fail(PLAN_ERROR_CODES.CYCLE_DETECTED,
            `Dependency cycle detected: ${cycle.join(' -> ')}`,
            { taskId: cycle[0], cycle })
        }
      }
      stack.pop()
      color.set(id, 2)
    }
    for (const id of ids) {
      if ((color.get(id) ?? 0) === 0) visit(id)
    }
    const ordered = new Set(topologicalOrder)
    for (const id of ids) {
      if (!ordered.has(id)) {
        fail(PLAN_ERROR_CODES.UNREACHABLE_TASK,
          `Task ${id} cannot be scheduled because of a dependency cycle`,
          { taskId: id })
      }
    }
  } else if (ids.some((id) => tasksById.get(id).stage === 'deliver')) {
    // When the plan has deliver tasks, every task must contribute to at least
    // one deliverable. Orphan branches would never block delivery and are dead work.
    const deliverIds = ids.filter((id) => tasksById.get(id).stage === 'deliver')
    const contributes = new Set(deliverIds)
    const stack = [...deliverIds]
    while (stack.length > 0) {
      const id = stack.pop()
      for (const dep of graphDeps.get(id)) {
        if (!contributes.has(dep)) {
          contributes.add(dep)
          stack.push(dep)
        }
      }
    }
    for (const id of ids) {
      if (!contributes.has(id)) {
        fail(PLAN_ERROR_CODES.UNREACHABLE_TASK,
          `Task ${id} is not reachable from any deliver task`,
          { taskId: id })
      }
    }
  }

  if (errors.length > 0) return { valid: false, errors }
  return { valid: true, errors: [], topologicalOrder }
}
