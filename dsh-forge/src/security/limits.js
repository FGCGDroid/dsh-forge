/**
 * 配额与超时（规格 §6.4 上传限制 + §10.2 SEC-006 / SEC-009）。
 *
 * 诚实边界：本模块**不是沙箱**。它只做预算判定与超时控制；
 * 真正的进程隔离、内存上限、磁盘配额必须由操作系统或容器提供（§6.1）。
 */

export const DEFAULT_UPLOAD_LIMITS = Object.freeze({
  fileBytes: 32 * 1024 * 1024,
  totalBytes: 128 * 1024 * 1024,
  files: 64,
  unpackedBytes: 512 * 1024 * 1024,
})

/**
 * 上传预算判定（SEC-006：超出总配额要拒绝并清理临时数据）。
 *
 * @param {{files: Array<{name: string, size: number}>, unpackedBytes?: number}} input
 * @param {object} [limits]
 */
export function checkUploadBudget(input, limits = DEFAULT_UPLOAD_LIMITS) {
  const files = Array.isArray(input?.files) ? input.files : []
  const problems = []

  if (files.length > limits.files) {
    problems.push(`文件数 ${files.length} 超过上限 ${limits.files}`)
  }

  let total = 0
  for (const file of files) {
    const size = Number(file?.size ?? 0)
    if (!Number.isFinite(size) || size < 0) {
      problems.push(`文件 ${file?.name ?? '(未命名)'} 的大小非法：${String(file?.size)}`)
      continue
    }
    if (size > limits.fileBytes) problems.push(`文件 ${file.name} 大小 ${size} 超过单文件上限 ${limits.fileBytes}`)
    total += size
  }

  if (total > limits.totalBytes) problems.push(`总大小 ${total} 超过上限 ${limits.totalBytes}`)

  const unpacked = input?.unpackedBytes
  if (unpacked !== undefined) {
    if (!Number.isFinite(unpacked) || unpacked < 0) problems.push('unpackedBytes 非法')
    else if (unpacked > limits.unpackedBytes) problems.push(`解压后 ${unpacked} 超过上限 ${limits.unpackedBytes}`)
  }

  if (problems.length > 0) {
    return {
      ok: false,
      code: 'UPLOAD_QUOTA_EXCEEDED',
      category: 'RESOURCE',
      problems,
      cleanup: '需要删除已落盘的临时文件（本模块不做删除，由调用方执行并记录）',
      total_bytes: total,
    }
  }
  return { ok: true, total_bytes: total, limits }
}

/**
 * 超时控制（SEC-009）。超时后取消，并给出 RESOURCE 类错误。
 *
 * 注意：这里只能取消**本进程的 Promise**；如果被包装的是外部进程，
 * 调用方必须自己 kill 子进程——本模块不冒充能做到。
 *
 * @template T
 * @param {Promise<T> | ((signal: AbortSignal) => Promise<T>)} work
 * @param {{timeoutMs: number, onTimeout?: () => void, label?: string}} options
 */
export async function withTimeout(work, { timeoutMs, onTimeout, label = 'task' } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('timeoutMs 必须是正整数')
  }

  const controller = new AbortController()
  let timer

  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      try {
        onTimeout?.()
      } catch {
        // onTimeout 失败不影响错误语义
      }
      const error = new Error(`${label} 超时（${timeoutMs}ms）`)
      error.category = 'RESOURCE'
      error.code = 'TIMEOUT'
      error.retryable = true
      reject(error)
    }, timeoutMs)
  })

  try {
    const running = typeof work === 'function' ? work(controller.signal) : work
    return await Promise.race([running, timeout])
  } finally {
    clearTimeout(timer)
  }
}
