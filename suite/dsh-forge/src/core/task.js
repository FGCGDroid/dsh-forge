/**
 * 任务状态机（V2.0 规格 §4.1 / §4.2）。
 *
 * §4.1 的状态与允许迁移：
 *   CREATED → VALIDATING|CANCELLED
 *   VALIDATING → READY|REJECTED|FAILED
 *   READY → RUNNING|CANCELLED
 *   RUNNING → PAUSED|SUCCEEDED|FAILED|CANCELLED|NEEDS_APPROVAL
 *   NEEDS_APPROVAL → RUNNING|REJECTED|CANCELLED
 *   PAUSED → READY|RUNNING|CANCELLED
 *   FAILED → READY|CANCELLED
 *   SUCCEEDED / REJECTED / CANCELLED → 终态
 *
 * §4.2 的执行约束里可被本模块强制的两条：
 *   · 任务暂停后不得继续后台执行未批准的步骤 → PAUSED 不能直接跳 SUCCEEDED
 *   · 恢复要创建新的 Run，不覆盖历史 → recordRun 只追加，不改旧 Run
 */

import { TASK_STATUSES } from './schema.js'

export const TERMINAL_STATUSES = Object.freeze(['SUCCEEDED', 'REJECTED', 'CANCELLED'])

export const TRANSITIONS = Object.freeze({
  CREATED: ['VALIDATING', 'CANCELLED'],
  VALIDATING: ['READY', 'REJECTED', 'FAILED', 'NEEDS_REPLAN'],
  READY: ['RUNNING', 'CANCELLED', 'BLOCKED', 'NEEDS_REPLAN', 'RETRY_WAIT'],
  RUNNING: ['PAUSED', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'NEEDS_APPROVAL',
    'CANCEL_REQUESTED', 'TIMED_OUT', 'BLOCKED', 'NEEDS_REPLAN'],
  NEEDS_APPROVAL: ['RUNNING', 'REJECTED', 'CANCELLED'],
  PAUSED: ['READY', 'RUNNING', 'CANCELLED', 'NEEDS_REPLAN'],
  SUCCEEDED: [],
  FAILED: ['READY', 'CANCELLED', 'RETRY_WAIT', 'NEEDS_REPLAN'],
  REJECTED: [],
  CANCELLED: [],
  BLOCKED: ['READY', 'CANCELLED', 'NEEDS_REPLAN'],
  CANCEL_REQUESTED: ['CANCELLED', 'FAILED', 'RUNNING', 'PAUSED', 'NEEDS_REPLAN'],
  TIMED_OUT: ['CANCEL_REQUESTED', 'FAILED', 'NEEDS_REPLAN', 'READY', 'CANCELLED'],
  RETRY_WAIT: ['READY', 'FAILED', 'CANCELLED'],
  NEEDS_REPLAN: [],
})

/** 单个 Task 的状态历史 */
export function createTaskState(id) {
  if (typeof id !== 'string' || id.trim() === '') throw new Error('task id 不能为空')
  return {
    id,
    status: null,
    history: [],
    runs: [],
  }
}

/**
 * 迁移。返回**新的**状态对象，不修改入参（便于恢复与审计比对）。
 *
 * @param {object} state createTaskState 的结果
 * @param {{to: string, at?: string, actor?: string, reason?: string, runId?: string}} input
 */
export function transition(state, input = {}) {
  const to = typeof input.to === 'string' ? input.to : ''
  const from = state.status

  if (!TASK_STATUSES.includes(to)) {
    return { ok: false, error: `未知目标状态：${JSON.stringify(to)}`, state }
  }

  // 首次迁移：只允许从 CREATED 起
  if (from === null) {
    if (to !== 'CREATED') {
      return { ok: false, error: `任务必须先进入 CREATED，不能直接到 ${to}`, state }
    }
    const event = { from: null, to, at: input.at ?? null, actor: input.actor ?? null, reason: input.reason ?? null }
    return { ok: true, state: { ...state, status: to, history: [...state.history, event] } }
  }

  const allowed = TRANSITIONS[from] ?? []
  if (!allowed.includes(to)) {
    return {
      ok: false,
      error: `非法迁移：${from} → ${to}（允许：${allowed.length === 0 ? '终态，无' : allowed.join(' / ')}）`,
      state,
    }
  }

  // 进入 RUNNING 必须带 runId（§4.2：恢复/重试要创建新的 Run）
  if (to === 'RUNNING' && (typeof input.runId !== 'string' || input.runId.trim() === '')) {
    return { ok: false, error: '进入 RUNNING 必须提供 runId（每次执行是一个新的 Run）', state }
  }

  const event = {
    from,
    to,
    at: input.at ?? null,
    actor: input.actor ?? null,
    reason: input.reason ?? null,
    ...(typeof input.runId === 'string' ? { runId: input.runId } : {}),
  }

  const nextRuns = to === 'RUNNING'
    ? [...state.runs, { id: input.runId, startedAt: input.at ?? null }]
    : state.runs

  return { ok: true, state: { ...state, status: to, history: [...state.history, event], runs: nextRuns } }
}

/** 终态判断 */
export const isTerminal = (state) => TERMINAL_STATUSES.includes(state.status)

/** 能否继续执行（§4.2：暂停/待审批时不得后台继续） */
export const canExecute = (state) => state.status === 'RUNNING'

/**
 * 记录一次 Run（只追加，不覆盖历史——§4.2 恢复原则）。
 * @returns {{ok: boolean, error?: string, runs?: object[]}}
 */
export function recordRun(state, run) {
  if (state === null || typeof state !== 'object' || !Array.isArray(state.runs)) {
    return { ok: false, error: 'state 不是合法的任务状态' }
  }
  if (run === null || typeof run !== 'object') return { ok: false, error: 'run 必须是对象' }
  if (typeof run.id !== 'string' || run.id.trim() === '') return { ok: false, error: 'run.id 不能为空' }
  if (state.runs.some((item) => item.id === run.id)) {
    return { ok: false, error: `run id 重复：${run.id}（历史 Run 不可覆盖）` }
  }
  return { ok: true, runs: [...state.runs, run] }
}

/** 从历史推断"是否可恢复"（规则：非终态，或 FAILED 可重试） */
export function recoverable(state) {
  if (state.status === null) return { ok: false, reason: '任务尚未开始' }
  if (state.status === 'FAILED') return { ok: true, next: 'READY', note: '受控重试：创建新的 Run' }
  if (state.status === 'RETRY_WAIT') return { ok: true, next: 'READY', note: '有限重试窗口已到，可创建新的 Run' }
  if (state.status === 'BLOCKED') return { ok: true, next: 'READY', note: '依赖恢复后显式重新排队' }
  if (state.status === 'TIMED_OUT') {
    return { ok: true, next: 'READY', note: '仅在确认底层执行已停止后显式恢复；不得自动重试' }
  }
  if (state.status === 'NEEDS_REPLAN') return { ok: false, reason: '需要重新规划；旧计划不会被覆盖' }
  if (state.status === 'CANCEL_REQUESTED') return { ok: false, reason: '取消请求仍在等待执行器确认' }
  if (isTerminal(state)) return { ok: false, reason: `终态 ${state.status} 不可恢复；如需重跑请新建任务` }
  return { ok: true, next: 'RUNNING', note: '从未完成状态继续；同一步骤必须幂等，否则新建 Run' }
}
