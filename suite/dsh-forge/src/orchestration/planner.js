import { randomUUID } from 'node:crypto'
import { validatePlan, PlanValidationError } from './plan-validator.js'

export { validatePlan, PlanValidationError, PLAN_ERROR_CODES, PLAN_STAGES } from './plan-validator.js'

const FLOWS = Object.freeze({
  rea: [['triage', 'research'], ['map', 'reverse-analyst'], ['dig', 'reverse-analyst'],
    ['verify', 'evidence-analyst'], ['deliver', 'integrator']],
  craft: [['requirements', 'research'], ['study', 'research'], ['spec', 'architect'],
    ['build', 'developer'], ['check', 'tester'], ['review', 'reviewer'], ['deliver', 'integrator']],
  hybrid: [['triage', 'research'], ['map', 'reverse-analyst'], ['dig', 'reverse-analyst'],
    ['verify', 'evidence-analyst'], ['spec', 'architect'], ['build', 'developer'],
    ['check', 'tester'], ['review', 'reviewer'], ['deliver', 'integrator']],
})

/** Deterministic initial plan. The caller supplies scope and acceptance criteria. */
export function planGoal({ goal, mode, constraints = [], acceptance, maxTasks = 20, requiredEvidence = [] }) {
  if (typeof goal !== 'string' || !goal.trim() || !Object.hasOwn(FLOWS, mode) ||
      !Array.isArray(constraints) || !Array.isArray(acceptance) || !acceptance.length ||
      ![...constraints, ...acceptance].every(s => typeof s === 'string' && s.trim()) ||
      !Array.isArray(requiredEvidence)) {
    throw new Error('Goal, mode, constraints and acceptance criteria are required')
  }
  const flow = FLOWS[mode]
  if (!Number.isSafeInteger(maxTasks) || flow.length > maxTasks) throw new Error('Task budget exceeded')
  const id = randomUUID()
  const tasks = flow.map(([stage, role], index) => ({
    id: id + ':' + stage, stage, role,
    title: [stage + ': ' + goal.trim(), 'Constraints: ' + constraints.join('; '),
      'Acceptance: ' + acceptance.join('; ')].join('\n'),
    dependencies: stage === 'review' ? [id + ':build']
      : stage === 'deliver' && mode !== 'rea' ? [id + ':check', id + ':review']
      : index ? [id + ':' + flow[index - 1][0]] : [],
  }))
  const plan = {
    schema_version: '1.0', id, goal, mode, constraints, acceptance, tasks,
    ...(requiredEvidence.length > 0 ? { requiredEvidence } : {}),
  }
  const validation = validatePlan(plan)
  if (!validation.valid) throw new PlanValidationError(validation.errors, plan)
  return plan
}

/** Validate, then persist the plan as an artifact and register its tasks. */
export function submitPlan(store, project, plan, meta = {}) {
  const validation = validatePlan(plan)
  if (!validation.valid) throw new PlanValidationError(validation.errors, plan)
  const correlationId = typeof meta.correlationId === 'string' && meta.correlationId.trim() !== ''
    ? meta.correlationId : (typeof plan.correlationId === 'string' ? plan.correlationId : undefined)
  const hash = store.putArtifact(project, JSON.stringify(plan), 'application/json',
    correlationId ? { correlationId, workflowId: plan.id } : { workflowId: plan.id })
  store.addTasks(project, plan.tasks, {
    workflowId: plan.id,
    ...(Number.isSafeInteger(plan.maxAttempts) ? { maxAttempts: plan.maxAttempts } : {}),
    ...(correlationId ? { correlationId } : {}),
  })
  return { planHash: hash, taskCount: plan.tasks.length }
}
