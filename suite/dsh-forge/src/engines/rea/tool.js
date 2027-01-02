/**
 * `forge_rea` DSH tool: exposes the 12-domain REA capability matrix and routes
 * bounded local analyses or explicitly hosted external providers.
 */

import { REA_CAPABILITY_MATRIX } from './capabilities.js'
import { decide } from '../../security/policy.js'

const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''
const message = (error) => (error instanceof Error ? error.message : String(error)).slice(0, 1000)

function errorResult(code, error, extra = {}) {
  return { ok: false, error_code: code, error, ...extra }
}

export function reaToolDefinition(engine, { authorize, localAllowed = true } = {}) {
  if (!engine || typeof engine.capabilities !== 'function' || typeof engine.analyze !== 'function') {
    throw new Error('A ReaEngine instance is required')
  }
  if (authorize !== undefined && typeof authorize !== 'function') throw new Error('reaAuthorizer must be a function')
  const capabilities = new Set(REA_CAPABILITY_MATRIX.map((entry) => entry.id))
  return {
    name: 'forge_rea',
    description: 'REA 能力矩阵与受控分析：capabilities 列出 12 个能力域及本地/提供器路由；'
      + 'analyze 先经宿主授权回调，再按超时/取消/健康检查调用本地实现或注册的 REA 提供器。'
      + 'Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis '
      + '属于提供器能力；当前已安装的 dsh-rea-workbench MCP 工具会按调用 Agent 作用域自动接入，'
      + '默认只读映射与本地分析放行，写/系统工具需要宿主 reaAuthorizer 与工作台门禁，未注册健康提供器时明确失败。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['capabilities', 'analyze'] },
        capability: { type: 'string', enum: REA_CAPABILITY_MATRIX.map((entry) => entry.id) },
        input: { type: 'object', additionalProperties: true, description: '按能力域传入，例如 triage/static-analysis 的 path、version-compare 的 before/after、protocol-analysis 的 har、license-analysis 的 document；提供器能力可用 {tool:"analyze_function", args:{...}} 或 input.tool 选择该能力允许的具体 REA MCP 工具' },
        providerId: { type: 'string', minLength: 1 },
        timeoutMs: { type: 'integer', minimum: 1, maximum: 3600000 },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args = {}, context = {}) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        return errorResult('INVALID_ARGUMENTS', 'arguments must be an object')
      }
      if (args.action === 'capabilities') {
        const policy = decide({ action: 'rea.capabilities', capability: 'READ' })
        if (policy.decision !== 'ALLOW') {
          return errorResult(policy.reason_code, 'REA capabilities denied by policy', { decision: policy })
        }
        const matrix = typeof engine.capabilitiesWithHealth === 'function'
          ? await engine.capabilitiesWithHealth(context)
          : engine.capabilities()
        return {
          ok: true,
          capabilities: matrix,
          policy,
          note: 'local=true 表示内置实现；provider_required=true 由外部提供器执行（当前 DSH 已安装 dsh-rea-workbench 时自动注册 rea-workbench）；available 依据当前 Agent 作用域内工具健康状态。',
        }
      }
      if (args.action !== 'analyze') {
        return errorResult('INVALID_ARGUMENTS', 'action must be capabilities or analyze')
      }
      if (!capabilities.has(args.capability)) {
        return errorResult('INVALID_ARGUMENTS', 'unknown REA capability')
      }
      const input = args.input ?? {}
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        return errorResult('INVALID_ARGUMENTS', 'input must be an object')
      }
      if (args.providerId !== undefined && !nonEmpty(args.providerId)) {
        return errorResult('INVALID_ARGUMENTS', 'providerId must be a non-empty string when provided')
      }
      if (args.timeoutMs !== undefined &&
          (!Number.isSafeInteger(args.timeoutMs) || args.timeoutMs < 1 || args.timeoutMs > 3600000)) {
        return errorResult('INVALID_ARGUMENTS', 'timeoutMs must be an integer between 1 and 3600000')
      }
      const descriptor = REA_CAPABILITY_MATRIX.find((entry) => entry.id === args.capability)
      const localRoute = descriptor?.local === true && args.providerId === undefined
      const policy = decide({
        action: localRoute ? 'rea.analyze' : 'rea.provider.analyze',
        capability: localRoute ? 'READ' : 'EXECUTE',
        scope: { capability: args.capability, providerId: args.providerId ?? null },
      })
      if (policy.decision !== 'ALLOW') {
        return errorResult(policy.reason_code, 'REA analysis denied by policy', { decision: policy })
      }
      if (!localRoute && typeof authorize !== 'function') {
        return errorResult('REA_AUTHORIZATION_REQUIRED',
          'provider-routed REA analysis requires a host reaAuthorizer callback; no implicit authorization')
      }
      const verdict = async ({ capability, input: requestInput }) => {
        if (typeof authorize === 'function') {
          try {
            return await authorize({
              action: 'rea.analyze', capability, input: requestInput,
              providerId: args.providerId ?? null, context,
            }) === true
          } catch { return false }
        }
        return localAllowed === true && localRoute
      }
      try {
        const result = await engine.analyze(args.capability, input, {
          authorize: verdict,
          ...(context?.signal instanceof AbortSignal ? { signal: context.signal } : {}),
          ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          ...(args.providerId !== undefined ? { providerId: args.providerId } : {}),
          context,
        })
        return { ok: true, ...result, policy }
      } catch (error) {
        return errorResult(
          typeof error?.code === 'string' ? error.code : 'REA_ANALYSIS_FAILED',
          message(error),
          { capability: args.capability, ...(args.providerId ? { providerId: args.providerId } : {}) },
        )
      }
    },
  }
}

export default reaToolDefinition
