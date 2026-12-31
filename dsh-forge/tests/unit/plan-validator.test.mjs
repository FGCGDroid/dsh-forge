import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PLAN_ERROR_CODES,
  planGoal,
  validatePlan,
} from '../../src/orchestration/planner.js'

function plan(mode = 'hybrid') {
  return planGoal({
    goal: 'Deliver a verified sample',
    mode,
    constraints: ['Keep analysis read-only'],
    acceptance: ['Evidence and checks recorded'],
  })
}

function minimalPlan(tasks, mode = 'hybrid') {
  return {
    schema_version: '1.0',
    id: 'plan-test',
    goal: 'Test validation',
    mode,
    constraints: [],
    acceptance: ['Valid plan'],
    tasks,
  }
}

test('planGoal 三种模式的计划均通过 validatePlan；Hybrid 含独立 review，deliver 依赖均存在', () => {
  for (const mode of ['rea', 'craft', 'hybrid']) {
    const generated = plan(mode)
    const result = validatePlan(generated)
    assert.equal(result.valid, true, `${mode}: ${JSON.stringify(result.errors)}`)
    assert.deepEqual(result.errors, [])
    assert.deepEqual(result.topologicalOrder, generated.tasks.map((task) => task.id))
  }

  const hybrid = plan('hybrid')
  assert.deepEqual(hybrid.tasks.map((task) => task.stage),
    ['triage', 'map', 'dig', 'verify', 'spec', 'build', 'check', 'review', 'deliver'])
  const byStage = new Map(hybrid.tasks.map((task) => [task.stage, task]))
  assert.equal(byStage.get('review').role, 'reviewer')
  const deliver = byStage.get('deliver')
  const ids = new Set(hybrid.tasks.map((task) => task.id))
  assert.deepEqual(deliver.dependencies, [byStage.get('check').id, byStage.get('review').id])
  for (const dependency of deliver.dependencies) assert.ok(ids.has(dependency))
})

test('validatePlan 拒绝不存在的 dependencyId（MISSING_DEPENDENCY）', () => {
  const invalid = structuredClone(plan('hybrid'))
  const task = invalid.tasks.find((item) => item.stage === 'spec')
  task.dependencies.push('missing-task-id')
  const result = validatePlan(invalid)
  assert.equal(result.valid, false)
  assert.equal(result.topologicalOrder, undefined)
  const error = result.errors.find((item) => item.code === PLAN_ERROR_CODES.MISSING_DEPENDENCY)
  assert.ok(error, JSON.stringify(result.errors))
  assert.equal(error.taskId, task.id)
  assert.equal(error.dependencyId, 'missing-task-id')
  assert.ok(error.message.includes('missing-task-id'))
})

test('validatePlan 拒绝重复 ID（DUPLICATE_TASK_ID）', () => {
  const result = validatePlan(minimalPlan([
    { id: 'a', stage: 'triage', title: 'a', dependencies: [] },
    { id: 'a', stage: 'map', title: 'duplicate', dependencies: [] },
  ]))
  assert.equal(result.valid, false)
  assert.ok(result.errors.some((error) =>
    error.code === PLAN_ERROR_CODES.DUPLICATE_TASK_ID && error.taskId === 'a'))
})

test('validatePlan 拒绝自依赖（SELF_DEPENDENCY）', () => {
  const result = validatePlan(minimalPlan([
    { id: 'a', stage: 'triage', title: 'a', dependencies: ['a'] },
  ]))
  assert.equal(result.valid, false)
  assert.ok(result.errors.some((error) =>
    error.code === PLAN_ERROR_CODES.SELF_DEPENDENCY && error.taskId === 'a' && error.dependencyId === 'a'))
})

test('validatePlan 拒绝 A → B → A 环（CYCLE_DETECTED）', () => {
  const result = validatePlan(minimalPlan([
    { id: 'a', stage: 'triage', title: 'a', dependencies: ['b'] },
    { id: 'b', stage: 'map', title: 'b', dependencies: ['a'] },
  ]))
  assert.equal(result.valid, false)
  assert.equal(result.topologicalOrder, undefined)
  const cycle = result.errors.find((error) => error.code === PLAN_ERROR_CODES.CYCLE_DETECTED)
  assert.ok(cycle, JSON.stringify(result.errors))
  assert.ok(Array.isArray(cycle.cycle) && cycle.cycle.length >= 3)
  // 环上节点也无法被拓扑排序，必须一并报告为不可达。
  assert.ok(result.errors.some((error) => error.code === PLAN_ERROR_CODES.UNREACHABLE_TASK))
})

test('validatePlan 拒绝非法阶段（INVALID_STAGE）', () => {
  const invalid = structuredClone(plan('hybrid'))
  const task = invalid.tasks.find((item) => item.stage === 'map')
  task.stage = 'not-a-stage'
  const result = validatePlan(invalid)
  assert.equal(result.valid, false)
  assert.ok(result.errors.some((error) =>
    error.code === PLAN_ERROR_CODES.INVALID_STAGE && error.taskId === task.id))
})

test('validatePlan 拒绝不属于计划终点的不可达任务（UNREACHABLE_TASK）', () => {
  const invalid = structuredClone(plan('hybrid'))
  const deliver = invalid.tasks.find((task) => task.stage === 'deliver')
  invalid.tasks.push({
    id: 'orphan-task',
    stage: 'dig',
    role: 'reverse-analyst',
    title: 'orphan work that does not feed deliver',
    dependencies: [],
  })
  const result = validatePlan(invalid)
  assert.equal(result.valid, false)
  assert.ok(result.errors.some((error) =>
    error.code === PLAN_ERROR_CODES.UNREACHABLE_TASK && error.taskId === 'orphan-task'))
  assert.ok(invalid.tasks.some((task) => task.id === deliver.id), 'validator must not mutate the plan')
})

test('validatePlan 对结构错误返回结构化结果而不是静默放行', () => {
  for (const value of [null, [], {}, { tasks: [] }, { tasks: 'nope' }]) {
    const result = validatePlan(value)
    assert.equal(result.valid, false)
    assert.ok(result.errors.some((error) => error.code === PLAN_ERROR_CODES.INVALID_PLAN))
  }
})
