/**
 * 审批（规格 §6.3 决策结构 + §6.4「审批绑定具体操作，参数变化需重新审批」）。
 *
 * 从 policy.js 转出，便于按 §9 的 `src/security/approval` 结构引用；
 * 实现只有一份（policy.js），这里不做二次实现，避免两套规则漂移。
 */

export { approvalDigest, grantApproval, verifyApproval } from './policy.js'
