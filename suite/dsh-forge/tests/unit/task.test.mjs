/**
 * 任务状态机测试（规格 §4.1 / §4.2）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { TASK_STATUSES } from '../../src/core/schema.js'
import { TRANSITIONS, TERMINAL_STATUSES, canExecute, createTaskState, isTerminal, recordRun, recoverable, transition } from '../../src/core/task.js'

const started = () => {
  const state = createTaskState('t1')
  const result = transition(state, { to: 'CREATED' })
  assert.equal(result.ok, true, result.error)
  return result.state
}

test('§4.1 迁移表与规格一致（每个状态都可查）', () => {
  for (const status of TASK_STATUSES) {
    assert.ok(Array.isArray(TRANSITIONS[status]), `${status} 缺迁移表`)
  }
  assert.deepEqual([...TERMINAL_STATUSES], ['SUCCEEDED', 'REJECTED', 'CANCELLED'])
  for (const status of TERMINAL_STATUSES) assert.deepEqual(TRANSITIONS[status], [])
})

test('首次迁移只能进 CREATED', () => {
  const state = createTaskState('t')
  assert.equal(transition(state, { to: 'READY' }).ok, false)
  assert.equal(transition(state, { to: 'CREATED' }).ok, true)
})

test('正常路径：CREATED→VALIDATING→READY→RUNNING→SUCCEEDED', () => {
  let state = started()
  for (const [to, extra] of [
    ['VALIDATING', {}],
    ['READY', {}],
    ['RUNNING', { runId: 'run-1' }],
    ['SUCCEEDED', {}],
  ]) {
    const result = transition(state, { to, ...extra })
    assert.equal(result.ok, true, `${to}: ${result.error}`)
    state = result.state
  }
  assert.equal(state.status, 'SUCCEEDED')
  assert.equal(state.runs.length, 1)
  assert.equal(state.history.length, 5)
  assert.equal(isTerminal(state), true)
})

test('非法迁移：跳步、终态后迁移都被拒', () => {
  let state = started()
  assert.equal(transition(state, { to: 'RUNNING', runId: 'r' }).ok, false, 'CREATED→RUNNING 应被拒')

  state = transition(state, { to: 'VALIDATING' }).state
  state = transition(state, { to: 'READY' }).state
  state = transition(state, { to: 'RUNNING', runId: 'r1' }).state
  state = transition(state, { to: 'SUCCEEDED' }).state
  assert.equal(transition(state, { to: 'RUNNING', runId: 'r2' }).ok, false, '终态不可再迁')
})

test('进入 RUNNING 必须给 runId（每次执行是新 Run）', () => {
  let state = started()
  state = transition(state, { to: 'VALIDATING' }).state
  state = transition(state, { to: 'READY' }).state
  const noRun = transition(state, { to: 'RUNNING' })
  assert.equal(noRun.ok, false)
  assert.match(noRun.error, /runId/)
})

test('§4.2 PAUSED 不能直接 SUCCEEDED（不得后台继续）', () => {
  let state = started()
  state = transition(state, { to: 'VALIDATING' }).state
  state = transition(state, { to: 'READY' }).state
  state = transition(state, { to: 'RUNNING', runId: 'r1' }).state
  state = transition(state, { to: 'PAUSED' }).state

  assert.equal(canExecute(state), false, '暂停时不得执行')
  assert.equal(transition(state, { to: 'SUCCEEDED' }).ok, false)
  assert.equal(transition(state, { to: 'RUNNING', runId: 'r2' }).ok, true, '恢复要带新 runId')
})

test('recordRun：只追加，重复 id 被拒', () => {
  const state = started()
  const added = recordRun(state, { id: 'run-1', startedAt: 'x' })
  assert.equal(added.ok, true)
  const again = recordRun({ ...state, runs: added.runs }, { id: 'run-1' })
  assert.equal(again.ok, false)
  assert.match(again.error, /重复/)
})

test('recoverable：FAILED 可重试，终态不可恢复', () => {
  let state = started()
  state = transition(state, { to: 'VALIDATING' }).state
  state = transition(state, { to: 'FAILED' }).state
  const retry = recoverable(state)
  assert.equal(retry.ok, true)
  assert.equal(retry.next, 'READY')

  const done = { ...state, status: 'SUCCEEDED' }
  assert.equal(recoverable(done).ok, false)
})

test('createTaskState 拒绝空 id', () => {
  assert.throws(() => createTaskState(''), /不能为空/)
})
