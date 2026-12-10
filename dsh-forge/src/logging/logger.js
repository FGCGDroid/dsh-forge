/**
 * 日志（规格 §12.1 字段表 + §6.5 隐私要求 + SEC-008）。
 *
 * §12.1 要求的字段，一个不少：
 *   timestamp（UTC）· level（DEBUG/INFO/WARN/ERROR）· project_id/task_id/run_id
 *   component/adapter_id · event · decision/reason_code · duration_ms
 *   artifact_ids · redaction
 *
 * 脱敏是本模块的硬职责：日志里**不得**出现 API Key、密码、Cookie、
 * Authorization 头、个人数据（§6.5）。脱敏规则版本写进 `redaction` 字段，
 * 便于事后判断某条日志是否经过清洗。
 */

export const LOG_LEVELS = Object.freeze(['DEBUG', 'INFO', 'WARN', 'ERROR'])
export const REDACTION_RULE_VERSION = 'r1'

/** 需要脱敏的键名（大小写不敏感；含子串即命中） */
const SECRET_KEY_PATTERNS = [
  /api[-_]?key/i,
  /secret/i,
  /password/i,
  /passwd/i,
  /token/i,
  /cookie/i,
  /authorization/i,
  /private[-_]?key/i,
]

/** 值形态的兜底：常见密钥前缀直接打码 */
const SECRET_VALUE_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bsk-[A-Za-z0-9]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
]

const MASK = '[REDACTED]'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isSecretKey = (key) => SECRET_KEY_PATTERNS.some((pattern) => pattern.test(key))

/** 深度脱敏（不修改入参） */
export function redact(value, seen = new WeakSet()) {
  if (typeof value === 'string') {
    let out = value
    for (const pattern of SECRET_VALUE_PATTERNS) out = out.replace(pattern, MASK)
    return out
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, seen))
  if (!isObject(value)) return value
  if (seen.has(value)) return '[CIRCULAR]'
  seen.add(value)

  const out = {}
  for (const [key, item] of Object.entries(value)) {
    out[key] = isSecretKey(key) ? MASK : redact(item, seen)
  }
  return out
}

/** 是否有任何内容被脱敏（用于标注 redaction 字段） */
export function wasRedacted(original, redacted) {
  return JSON.stringify(original) !== JSON.stringify(redacted)
}

/**
 * 组装一条符合 §12.1 的日志记录。
 *
 * @param {object} input
 * @param {'DEBUG'|'INFO'|'WARN'|'ERROR'} input.level
 * @param {string} input.component 来源模块（例如 security/policy）
 * @param {string} input.event 稳定事件名（例如 policy.deny）
 * @param {object} [input.fields] 其余字段（project_id/task_id/run_id/adapter_id/decision/reason_code/duration_ms/artifact_ids…）
 */
export function record(input = {}) {
  const level = LOG_LEVELS.includes(input.level) ? input.level : 'INFO'
  const fields = isObject(input.fields) ? input.fields : {}
  const cleanFields = redact(fields)
  const redactionApplied = wasRedacted(fields, cleanFields)

  const entry = {
    timestamp: new Date(typeof input.now === 'number' ? input.now : Date.now()).toISOString(),
    level,
    project_id: cleanFields.project_id ?? null,
    task_id: cleanFields.task_id ?? null,
    run_id: cleanFields.run_id ?? null,
    component: typeof input.component === 'string' ? input.component : 'unknown',
    adapter_id: cleanFields.adapter_id ?? null,
    event: typeof input.event === 'string' ? input.event : 'unknown',
    decision: cleanFields.decision ?? null,
    reason_code: cleanFields.reason_code ?? null,
    duration_ms: typeof cleanFields.duration_ms === 'number' ? cleanFields.duration_ms : null,
    artifact_ids: Array.isArray(cleanFields.artifact_ids) ? cleanFields.artifact_ids : [],
    redaction: redactionApplied ? REDACTION_RULE_VERSION : null,
    // 规格 §12.1 是平铺字段表，所以其余字段平铺在顶层（不埋进 extra）
    ...Object.fromEntries(
      Object.entries(cleanFields).filter(([key]) => ![
        'project_id', 'task_id', 'run_id', 'adapter_id', 'decision',
        'reason_code', 'duration_ms', 'artifact_ids',
      ].includes(key)),
    ),
  }
  return entry
}

/** 创建一个把日志交给 sink 的 logger（sink 由调用方注入，便于测试与宿主接管） */
export function createLogger({ sink = () => {}, component = 'dsh-forge', now } = {}) {
  const write = (level, event, fields) => {
    const entry = record({ level, component, event, fields, now })
    try {
      sink(entry)
    } catch {
      // 日志失败不得影响主流程；但也不能假称写入成功
      return { ok: false, entry, error: 'sink 抛错' }
    }
    return { ok: true, entry }
  }
  return {
    debug: (event, fields) => write('DEBUG', event, fields),
    info: (event, fields) => write('INFO', event, fields),
    warn: (event, fields) => write('WARN', event, fields),
    error: (event, fields) => write('ERROR', event, fields),
  }
}
