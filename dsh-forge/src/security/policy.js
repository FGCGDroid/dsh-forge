/**
 * Security Core：策略引擎（V2.0 规格 §6.3 / §6.4）。
 *
 * 规格原文要求（要点）：
 *   · 未登记工具默认拒绝；**策略异常、策略服务不可用或资源范围无法解析时不得降级为允许**
 *   · 返回结构：decision（ALLOW / DENY / REQUIRE_APPROVAL）、reason_code、policy_id、scope、expires_at
 *   · 风险分类采用**显式工具注册表**，名称正则只能作为补充
 *   · 审批绑定具体操作；**任何关键参数变化都应重新审批**
 *
 * 诚实边界（规格 §6.1 也这么要求）：
 *   本模块是**决策与审批绑定**，不是沙箱。它无法阻止模型绕开工具直接用宿主能力。
 */

import { createHash, randomUUID } from 'node:crypto'

export const POLICY_ID = 'dsh-forge/policy@1'
export const DECISIONS = Object.freeze(['ALLOW', 'DENY', 'REQUIRE_APPROVAL'])
export const CAPABILITIES = Object.freeze(['READ', 'WRITE', 'EXECUTE', 'NETWORK', 'SYSTEM'])
const consumedNonces = new Map()

/** 默认拒绝：只有登记在册的动作才可能被允许 */
export const REGISTRY = Object.freeze({
  'project.init': { capabilities: ['WRITE'], requiresApproval: true },
  'project.read': { capabilities: ['READ'], requiresApproval: false },
  'task.transition': { capabilities: ['WRITE'], requiresApproval: false, note: '只写状态与审计' },
  'task.read': { capabilities: ['READ'], requiresApproval: false },
  'evidence.record': { capabilities: ['WRITE'], requiresApproval: false, note: '只追加证据' },
  'evidence.read': { capabilities: ['READ'], requiresApproval: false },
  'adapter.list': { capabilities: ['READ'], requiresApproval: false },
  'adapter.execute': { capabilities: ['EXECUTE'], requiresApproval: true, note: '执行外部适配器必须逐次批准' },
  'report.build': { capabilities: ['READ'], requiresApproval: false },
  'workflow.plan': { capabilities: ['WRITE'], requiresApproval: false, note: '持久化计划与任务，不执行外部动作' },
  'workflow.read': { capabilities: ['READ'], requiresApproval: false },
  'workflow.run': { capabilities: ['EXECUTE'], requiresApproval: false, note: '启动编排 Runtime；每个 adapter.execute 仍需单独审批' },
  'workflow.cancel': { capabilities: ['WRITE'], requiresApproval: false },
  'workflow.approve': { capabilities: ['SYSTEM'], requiresApproval: false, note: '写入限时 adapter 执行审批；DSH 宿主在工具入口另行向用户确认' },
})

const decision = (value, reasonCode, extra = {}) => ({
  decision: value,
  reason_code: reasonCode,
  policy_id: POLICY_ID,
  scope: extra.scope ?? null,
  expires_at: extra.expiresAt ?? null,
  ...(extra.detail === undefined ? {} : { detail: extra.detail }),
})

/**
 * 判定一次动作。
 * **失败关闭**：任何异常都返回 DENY。
 *
 * @param {{action: string, capability?: string, write?: boolean, network?: boolean, approval?: object, scope?: string, now?: number}} input
 */
export function decide(input = {}) {
  try {
    const action = typeof input.action === 'string' ? input.action.trim() : ''
    if (action === '') return decision('DENY', 'ACTION_MISSING')

    if (!Object.hasOwn(REGISTRY, action)) return decision('DENY', 'ACTION_NOT_REGISTERED', { scope: action })
    const entry = REGISTRY[action]

    if (typeof input.capability === 'string' && input.capability !== '') {
      if (!CAPABILITIES.includes(input.capability)) return decision('DENY', 'CAPABILITY_UNKNOWN', { scope: action })
      if (!entry.capabilities.includes(input.capability)) return decision('DENY', 'CAPABILITY_NOT_DECLARED', { scope: action })
    }

    if (input.network === true && !entry.capabilities.includes('NETWORK')) {
      return decision('DENY', 'NETWORK_NOT_DECLARED', { scope: action })
    }
    if (input.write === true && !entry.capabilities.includes('WRITE')) {
      return decision('DENY', 'WRITE_NOT_DECLARED', { scope: action })
    }

    if (entry.requiresApproval === true) {
      const approved = verifyApproval(input.approval, { action, scope: input.scope }, input.now, {
        consume: input.consumeApproval === true,
      })
      if (!approved.ok) {
        return decision('REQUIRE_APPROVAL', approved.reason_code, { scope: action, detail: approved.detail })
      }
      return decision('ALLOW', 'APPROVED', { scope: action, expiresAt: input.approval.expires_at })
    }

    return decision('ALLOW', 'REGISTERED', { scope: action })
  } catch (error) {
    return decision('DENY', 'POLICY_ERROR', { detail: error instanceof Error ? error.message : String(error) })
  }
}

/** 操作摘要：绑定动作与关键参数（参数一变，摘要就变 → 审批失效） */
export function approvalDigest(action, scope) {
  return createHash('sha256').update(`${action}\u0000${JSON.stringify(scope ?? null)}`, 'utf8').digest('hex')
}

/**
 * Atomically consume a nonce in this host process. The map is pruned by
 * expiry, and a replay returns APPROVAL_REPLAYED. Cross-process persistence is
 * the responsibility of the host approval store.
 */
export function consumeApproval(approval, now = Date.now()) {
  const nonce = typeof approval?.nonce === 'string' ? approval.nonce.trim() : ''
  if (nonce === '') return { ok: false, reason_code: 'APPROVAL_NONCE_MISSING', detail: '审批缺少一次性 nonce' }
  for (const [key, expiresAt] of consumedNonces) {
    if (expiresAt <= now) consumedNonces.delete(key)
  }
  const expires = typeof approval.expires_at === 'string' ? Date.parse(approval.expires_at) : NaN
  if (!Number.isFinite(expires) || expires <= now) {
    return { ok: false, reason_code: 'APPROVAL_EXPIRED', detail: '审批已过期' }
  }
  if (consumedNonces.has(nonce)) {
    return { ok: false, reason_code: 'APPROVAL_REPLAYED', detail: '审批 nonce 已被消费，不能重放' }
  }
  consumedNonces.set(nonce, expires)
  return { ok: true }
}

/** 创建一份审批（一次性、带过期时间） */
export function grantApproval({ action, scope = null, actor = null, ttlMs = 5 * 60 * 1000, now = Date.now() }) {
  if (typeof action !== 'string' || action.trim() === '') {
    return { ok: false, error: 'action 不能为空' }
  }
  return {
    ok: true,
    approval: {
      action,
      scope,
      actor,
      nonce: randomUUID(),
      digest: approvalDigest(action, scope),
      granted_at: new Date(now).toISOString(),
      expires_at: new Date(now + ttlMs).toISOString(),
    },
  }
}

/**
 * 校验审批是否仍然有效（§6.4：关键参数变化必须重新审批）。
 * @returns {{ok: boolean, reason_code?: string, detail?: string}}
 */
export function verifyApproval(approval, expected, now = Date.now(), options = {}) {
  if (approval === null || typeof approval !== 'object') {
    return { ok: false, reason_code: 'APPROVAL_MISSING', detail: '该动作需要逐次审批' }
  }
  const action = typeof expected?.action === 'string' ? expected.action : ''
  if (approval.action !== action) {
    return { ok: false, reason_code: 'APPROVAL_ACTION_MISMATCH', detail: `审批绑定的是 ${approval.action}，不是 ${action}` }
  }
  const expectedDigest = approvalDigest(action, expected?.scope ?? null)
  if (approval.digest !== expectedDigest) {
    return { ok: false, reason_code: 'APPROVAL_PARAMS_CHANGED', detail: '关键参数已变化，需要重新审批' }
  }
  const expires = typeof approval.expires_at === 'string' ? Date.parse(approval.expires_at) : NaN
  if (Number.isNaN(expires)) return { ok: false, reason_code: 'APPROVAL_NO_EXPIRY', detail: '审批缺少有效过期时间' }
  if (expires <= now) return { ok: false, reason_code: 'APPROVAL_EXPIRED', detail: '审批已过期' }
  if (typeof approval.nonce !== 'string' || approval.nonce.trim() === '') {
    return { ok: false, reason_code: 'APPROVAL_NONCE_MISSING', detail: '审批缺少一次性 nonce' }
  }
  if (options?.consume === true) return consumeApproval(approval, now)
  return { ok: true }
}
