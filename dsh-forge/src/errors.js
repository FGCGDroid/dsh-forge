/**
 * 错误分类（规格 §12.2 表 + §12.3 恢复原则）。
 *
 * 七类：INPUT / PERMISSION / DEPENDENCY / RESOURCE / ADAPTER / STORAGE / INTERNAL，
 * 与规格表一一对应。每类带"处理"提示，便于 UI 直接呈现合法动作，
 * 而不是丢给用户一句"出错了"。
 */

export const ERROR_CATEGORIES = Object.freeze({
  INPUT: {
    examples: ['格式不支持', 'Schema 错误'],
    handling: '提示修正输入，不重试无效输入',
    retryable: false,
  },
  PERMISSION: {
    examples: ['策略拒绝', '审批缺失'],
    handling: '显示原因和合法授权路径',
    retryable: false,
  },
  DEPENDENCY: {
    examples: ['外部工具未安装', '版本不兼容'],
    handling: '给出依赖检查结果',
    retryable: false,
  },
  RESOURCE: {
    examples: ['超时', '内存或磁盘配额'],
    handling: '清理资源，按策略允许重试',
    retryable: true,
  },
  ADAPTER: {
    examples: ['工具异常退出', '输出无效'],
    handling: '隔离失败结果，保留诊断信息',
    retryable: false,
  },
  STORAGE: {
    examples: ['制品写入失败', '哈希不一致'],
    handling: '不标记任务成功，保护已有数据',
    retryable: false,
  },
  INTERNAL: {
    examples: ['未预期异常'],
    handling: '生成关联 ID，避免暴露秘密和堆栈敏感数据',
    retryable: false,
  },
})

export const ERROR_CATEGORY_NAMES = Object.freeze(Object.keys(ERROR_CATEGORIES))

/**
 * 构造结构化错误。**不携带堆栈与密钥**（§12.2 INTERNAL 的要求）。
 *
 * @param {'INPUT'|'PERMISSION'|'DEPENDENCY'|'RESOURCE'|'ADAPTER'|'STORAGE'|'INTERNAL'} category
 * @param {string} code 稳定错误码，例如 POLICY_DENIED
 * @param {string} message 给人看的一句话
 * @param {object} [detail] 附加字段（会被调用方脱敏后再展示）
 */
export function createError(category, code, message, detail = {}) {
  if (!ERROR_CATEGORY_NAMES.includes(category)) {
    return createError('INTERNAL', 'ERROR_CATEGORY_INVALID', `未知错误类别：${String(category)}`, { code, message })
  }
  const meta = ERROR_CATEGORIES[category]
  const error = new Error(message)
  error.name = 'ForgeError'
  error.category = category
  error.code = code
  error.detail = detail
  error.retryable = meta.retryable
  error.handling = meta.handling
  return error
}

/** 把任意异常归类（未知一律 INTERNAL，并给出关联 ID） */
export function classify(error, correlationId) {
  if (error !== null && typeof error === 'object' && ERROR_CATEGORY_NAMES.includes(error.category)) {
    return {
      category: error.category,
      code: error.code ?? 'UNKNOWN',
      message: error.message,
      retryable: error.retryable === true,
      handling: error.handling ?? ERROR_CATEGORIES[error.category].handling,
    }
  }
  return {
    category: 'INTERNAL',
    code: 'UNEXPECTED',
    message: '未预期异常（详情已隐藏）',
    retryable: false,
    handling: ERROR_CATEGORIES.INTERNAL.handling,
    correlation_id: correlationId ?? null,
  }
}

/** 便于 UI 直接展示的一条摘要 */
export function describeError(error) {
  const info = classify(error)
  return `${info.category}/${info.code}: ${info.message}｜处理方式：${info.handling}${info.retryable ? '（可按策略重试）' : ''}`
}
