import { randomUUID } from 'node:crypto'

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
export function planGoal({ goal, mode, constraints = [], acceptance, maxTasks = 20 }) {
  if (typeof goal !== 'string' || !goal.trim() || !Object.hasOwn(FLOWS, mode) ||
      !Array.isArray(constraints) || !Array.isArray(acceptance) || !acceptance.length ||
      ![...constraints, ...acceptance].every(s => typeof s === 'string' && s.trim())) {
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
  return { schema_version: '1.0', id, goal, mode, constraints, acceptance, tasks }
}

/** Persist the plan as an artifact and register its tasks. */
export function submitPlan(store, project, plan) {
  const hash = store.putArtifact(project, JSON.stringify(plan), 'application/json')
  store.addTasks(project, plan.tasks)
  return { planHash: hash, taskCount: plan.tasks.length }
}
