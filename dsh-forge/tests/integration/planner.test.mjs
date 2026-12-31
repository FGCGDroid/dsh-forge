import test from 'node:test'
import assert from 'node:assert/strict'
import { ForgeStore } from '../../src/core/durable-store.js'
import {
  PlanValidationError,
  planGoal,
  submitPlan,
  validatePlan,
} from '../../src/orchestration/planner.js'

function planFor(mode) {
  return planGoal({
    goal: `Deliver ${mode} workflow`,
    mode,
    constraints: ['Scoped workspace'],
    acceptance: ['Verification completed'],
  })
}

test('REA / Craft / Hybrid：Planner → validatePlan → submitPlan 全部持久化成功', () => {
  for (const mode of ['rea', 'craft', 'hybrid']) {
    const store = new ForgeStore(':memory:')
    try {
      const project = store.createProject(`planner-${mode}`)
      const plan = planFor(mode)
      const validation = validatePlan(plan)
      assert.equal(validation.valid, true, `${mode}: ${JSON.stringify(validation.errors)}`)
      const result = submitPlan(store, project, plan)
      assert.match(result.planHash, /^[0-9a-f]{64}$/)
      assert.equal(result.taskCount, plan.tasks.length)

      const rows = store.db.prepare('SELECT id,title FROM tasks WHERE project_id=? ORDER BY rowid').all(project)
      assert.deepEqual(rows.map((row) => row.id), plan.tasks.map((task) => task.id))

      const dependencies = store.db.prepare(`SELECT d.task_id, d.dependency_id FROM dependencies d
        JOIN tasks t ON t.id=d.task_id WHERE t.project_id=?`).all(project)
        .map((row) => `${row.task_id}<-${row.dependency_id}`)
        .sort()
      const expected = plan.tasks.flatMap((task) =>
        task.dependencies.map((dependency) => `${task.id}<-${dependency}`)).sort()
      assert.deepEqual(dependencies, expected)

      const artifact = store.db.prepare('SELECT hash,content FROM artifacts WHERE project_id=?').get(project)
      assert.equal(artifact.hash, result.planHash)
      assert.deepEqual(JSON.parse(Buffer.from(artifact.content).toString('utf8')), plan)
      for (const task of plan.tasks) {
        assert.equal(store.getTaskState(project, task.id).status, 'READY')
      }
    } finally {
      store.close()
    }
  }
})

test('Hybrid deliver 只在 check 与 review 等必要前置全部成功后进入可领取状态', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('deliver-gate')
    const plan = planFor('hybrid')
    assert.equal(validatePlan(plan).valid, true)
    submitPlan(store, project, plan)
    const byStage = new Map(plan.tasks.map((task) => [task.stage, task]))
    const deliver = byStage.get('deliver')
    const succeeded = new Set()

    const claim = () => {
      const task = store.claim(project)
      assert.ok(task, 'expected a claimable task')
      const planned = plan.tasks.find((item) => item.id === task.id)
      for (const dependency of planned.dependencies) {
        assert.ok(succeeded.has(dependency), `${task.id} claimed before dependency ${dependency} succeeded`)
      }
      return task
    }
    const complete = (task) => {
      store.complete(project, task.id, task.token, JSON.stringify({ taskId: task.id }))
      succeeded.add(task.id)
    }

    assert.equal(store.claim(project, 60000, [deliver.id]), null)
    for (const stage of ['triage', 'map', 'dig', 'verify', 'spec', 'build']) {
      const task = claim()
      assert.equal(task.id, byStage.get(stage).id)
      complete(task)
    }
    // build 完成后 check/review 才可运行，deliver 仍被阻塞。
    assert.equal(store.claim(project, 60000, [deliver.id]), null)
    const check = claim()
    assert.equal(check.id, byStage.get('check').id)
    complete(check)
    assert.equal(store.claim(project, 60000, [deliver.id]), null, 'review 未成功前 deliver 不可领取')
    const review = claim()
    assert.equal(review.id, byStage.get('review').id)
    complete(review)
    const deliverTask = store.claim(project, 60000, [deliver.id])
    assert.ok(deliverTask, 'deliver 应在 check 与 review 都成功后进入可领取状态')
    assert.equal(deliverTask.id, deliver.id)
    complete(deliverTask)
    assert.equal(store.claim(project), null)
    assert.equal(store.getTaskState(project, deliver.id).status, 'SUCCEEDED')
  } finally {
    store.close()
  }
})

test('submitPlan 在写入前拒绝悬空依赖与环依赖（结构化错误、无任务/产物残留）', () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('invalid-plans')
    const missing = structuredClone(planFor('hybrid'))
    missing.tasks.find((task) => task.stage === 'build').dependencies.push('ghost')
    assert.throws(() => submitPlan(store, project, missing), (error) => {
      assert.ok(error instanceof PlanValidationError)
      assert.ok(Array.isArray(error.errors))
      assert.ok(error.errors.some((item) => item.code === 'MISSING_DEPENDENCY'))
      return true
    })

    const cyclic = {
      schema_version: '1.0',
      id: 'cyclic',
      goal: 'cycle',
      mode: 'hybrid',
      constraints: [],
      acceptance: ['x'],
      tasks: [
        { id: 'a', stage: 'triage', role: 'research', title: 'a', dependencies: ['b'] },
        { id: 'b', stage: 'map', role: 'reverse-analyst', title: 'b', dependencies: ['a'] },
      ],
    }
    assert.throws(() => submitPlan(store, project, cyclic), (error) => {
      assert.ok(error instanceof PlanValidationError)
      assert.ok(error.errors.some((item) => item.code === 'CYCLE_DETECTED'))
      return true
    })

    assert.equal(store.db.prepare('SELECT count(*) AS n FROM tasks WHERE project_id=?').get(project).n, 0)
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM artifacts WHERE project_id=?').get(project).n, 0)

    // 有效计划仍可正常提交
    const valid = planFor('hybrid')
    const result = submitPlan(store, project, valid)
    assert.equal(result.taskCount, valid.tasks.length)
  } finally {
    store.close()
  }
})
