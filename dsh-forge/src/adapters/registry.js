/**
 * Adapter 注册表（V2.0 规格 §7.1 / §7.2）。
 *
 * §7.1 生命周期（严格顺序）：
 *   initialize → healthCheck → describeCapabilities → validateInput
 *              → execute → collectArtifacts → shutdown
 *   （cancel 可在任意运行期插入）
 *
 * §7.2 清单字段（本模块强制校验的）：
 *   id / name / version / capabilities / permissions / inputs / outputs /
 *   timeouts / license / source
 *
 * 本模块**不执行任何适配器**：它只登记清单、校验能力声明、推进生命周期状态。
 * 规格 §7.2 明确"适配器排序只是建议，接入前必须验证宿主真实协议"，
 * 所以这里不假装能调用 Ghidra/JADX/Frida。
 */

import { ADAPTER_LIFECYCLE, ADAPTER_CAPABILITIES } from '../core/schema.js'

/** 转出枚举，便于调用方只看一个模块 */
export { ADAPTER_LIFECYCLE, ADAPTER_CAPABILITIES }

export const DECLARED_FIELDS = Object.freeze([
  'id', 'name', 'version', 'capabilities', 'permissions',
  'inputs', 'outputs', 'timeouts', 'license', 'source',
])

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''

/** 校验一个 Adapter 清单 */
export function validateManifest(manifest) {
  const errors = []
  if (!isObject(manifest)) return { ok: false, errors: ['manifest 必须是对象'], value: null }

  if (!nonEmpty(manifest.id)) errors.push('缺少 id')
  if (!nonEmpty(manifest.name)) errors.push('缺少 name')
  if (!nonEmpty(manifest.version)) errors.push('缺少 version')

  if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length === 0) {
    errors.push('capabilities 必须是非空数组')
  } else {
    for (const capability of manifest.capabilities) {
      if (!ADAPTER_CAPABILITIES.includes(capability)) {
        errors.push(`未知能力：${JSON.stringify(capability)}（允许 ${ADAPTER_CAPABILITIES.join(' / ')}）`)
      }
    }
  }

  // permissions 是「对宿主声明的权限」，不能超出能力声明
  if (manifest.permissions !== undefined) {
    if (!Array.isArray(manifest.permissions)) errors.push('permissions 必须是数组')
    else {
      for (const permission of manifest.permissions) {
        if (!ADAPTER_CAPABILITIES.includes(permission)) {
          errors.push(`未知权限：${JSON.stringify(permission)}`)
        } else if (Array.isArray(manifest.capabilities) && !manifest.capabilities.includes(permission)) {
          errors.push(`权限 ${permission} 未在 capabilities 中声明（不能声明超出能力的权限）`)
        }
      }
    }
  }

  if (!isObject(manifest.inputs)) errors.push('inputs 必须是对象（输入 Schema 引用）')
  if (!isObject(manifest.outputs)) errors.push('outputs 必须是对象（输出 Schema 引用）')
  if (!isObject(manifest.timeouts)) {
    errors.push('timeouts 必须是对象（例如 {execute_ms: 60000}）')
  } else if (!Number.isInteger(manifest.timeouts.execute_ms) || manifest.timeouts.execute_ms <= 0) {
    errors.push('timeouts.execute_ms 必须是正整数')
  }
  if (!nonEmpty(manifest.license)) errors.push('缺少 license')
  if (!nonEmpty(manifest.source)) errors.push('缺少 source（工具来源，便于校验下载来源与哈希）')

  if (errors.length > 0) return { ok: false, errors, value: null }

  return {
    ok: true,
    errors: [],
    value: {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      capabilities: [...new Set(manifest.capabilities)],
      permissions: Array.isArray(manifest.permissions) ? [...new Set(manifest.permissions)] : [],
      inputs: manifest.inputs,
      outputs: manifest.outputs,
      timeouts: manifest.timeouts,
      license: manifest.license,
      source: manifest.source,
      lifecycle: [...ADAPTER_LIFECYCLE],
    },
  }
}

/** 创建注册表 */
export function createRegistry() {
  const adapters = new Map()
  return {
    /** 登记（重复 id 拒绝；清单不合格拒绝） */
    register(manifest) {
      const verdict = validateManifest(manifest)
      if (!verdict.ok) return { ok: false, errors: verdict.errors }
      if (adapters.has(verdict.value.id)) {
        return { ok: false, errors: [`adapter id 重复：${verdict.value.id}`] }
      }
      adapters.set(verdict.value.id, { manifest: verdict.value, phase: null, history: [] })
      return { ok: true, id: verdict.value.id }
    },
    list() {
      return [...adapters.values()].map((entry) => ({
        id: entry.manifest.id,
        name: entry.manifest.name,
        version: entry.manifest.version,
        capabilities: entry.manifest.capabilities,
        phase: entry.phase,
      }))
    },
    get(id) {
      const entry = adapters.get(id)
      return entry === undefined ? null : { ...entry.manifest, phase: entry.phase }
    },
    /** 推进生命周期（只能向前；cancel 允许在运行期插入） */
    advance(id, phase) {
      const entry = adapters.get(id)
      if (entry === undefined) return { ok: false, error: `未登记的 adapter：${id}` }
      if (!ADAPTER_LIFECYCLE.includes(phase)) return { ok: false, error: `未知阶段：${phase}` }

      const currentIndex = entry.phase === null ? -1 : ADAPTER_LIFECYCLE.indexOf(entry.phase)
      const targetIndex = ADAPTER_LIFECYCLE.indexOf(phase)
      const outOfOrder = targetIndex !== currentIndex + 1

      if (phase === 'cancel') return { ok: false, error: 'cancel 不是阶段，请用 cancel(id)' }
      if (outOfOrder) {
        return {
          ok: false,
          error: `阶段必须按序推进：当前 ${entry.phase ?? '(未开始)'}，下一个应为 ${ADAPTER_LIFECYCLE[currentIndex + 1] ?? '(已结束)'}`,
        }
      }
      entry.phase = phase
      entry.history.push({ phase, at: new Date().toISOString() })
      return { ok: true, id, phase }
    },
    /** 只记录取消，不调用任何外部工具 */
    cancel(id, reason) {
      const entry = adapters.get(id)
      if (entry === undefined) return { ok: false, error: `未登记的 adapter：${id}` }
      entry.history.push({ phase: 'cancel', reason: typeof reason === 'string' ? reason : null, at: new Date().toISOString() })
      return { ok: true, id, cancelled: true, note: '仅登记取消；本模块不执行、不终止外部进程' }
    },
  }
}

/** 规格 §7.3 的首批适配器顺序（仅声明，未实现） */
export const PLANNED_ADAPTERS = Object.freeze([
  { id: 'jadx', purpose: 'APK/DEX 反编译', status: 'not-implemented' },
  { id: 'ghidra', purpose: '二进制静态分析', status: 'not-implemented' },
  { id: 'adb', purpose: 'Android 设备交互', status: 'not-implemented' },
  { id: 'frida', purpose: '运行时插桩', status: 'not-implemented' },
  { id: 'playwright', purpose: '浏览器观测与截图', status: 'not-implemented' },
])
