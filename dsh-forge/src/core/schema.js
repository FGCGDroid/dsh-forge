/**
 * 核心实体与 Schema（V2.0 规格 §5.1 / §5.4）。
 *
 * 规格要求：
 *   · 实体：Project / Task / Run / Evidence / Artifact / Report
 *   · 字段带 schema_version；显式版本号，向后兼容用次版本，破坏性变更升主版本
 *   · Evidence 状态只允许 OBSERVED / DERIVED / INFERRED / UNKNOWN（§5.3）
 *
 * 本文件只做**校验与规范化**，不读盘、不写盘。所有函数纯函数。
 */

/** 显式 schema 版本（§5.4） */
export const SCHEMA_VERSION = '1.0'

/** Evidence 状态（§5.3） */
export const EVIDENCE_STATUSES = Object.freeze(['OBSERVED', 'DERIVED', 'INFERRED', 'UNKNOWN'])

/** Task 状态（§4.1） */
export const TASK_STATUSES = Object.freeze([
  'CREATED', 'VALIDATING', 'READY', 'RUNNING',
  'NEEDS_APPROVAL', 'PAUSED', 'SUCCEEDED', 'FAILED', 'REJECTED', 'CANCELLED',
  'BLOCKED', 'CANCEL_REQUESTED', 'TIMED_OUT', 'RETRY_WAIT', 'NEEDS_REPLAN',
])

/** Adapter 生命周期阶段（§7.1） */
export const ADAPTER_LIFECYCLE = Object.freeze([
  'initialize', 'healthCheck', 'describeCapabilities', 'validateInput',
  'execute', 'cancel', 'collectArtifacts', 'shutdown',
])

/** Adapter 能力声明（§7.2） */
export const ADAPTER_CAPABILITIES = Object.freeze(['READ', 'WRITE', 'EXECUTE', 'NETWORK', 'SYSTEM'])

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''

/** 主版本兼容判定（§5.4：未知主版本应拒绝） */
export function compatibleVersion(version) {
  if (typeof version !== 'string') return { ok: false, error: 'schema_version 必须是字符串' }
  const [major] = version.split('.')
  const [expected] = SCHEMA_VERSION.split('.')
  if (major !== expected) {
    return { ok: false, error: `schema_version 主版本不兼容：${version}（本实现支持 ${SCHEMA_VERSION}）` }
  }
  return { ok: true }
}

const fail = (errors) => ({ ok: false, errors, value: null })
const pass = (value) => ({ ok: true, errors: [], value })

function requireVersion(input, errors) {
  if (input.schema_version === undefined) {
    errors.push('缺少 schema_version（§5.4 要求显式版本）')
    return
  }
  const verdict = compatibleVersion(input.schema_version)
  if (!verdict.ok) errors.push(verdict.error)
}

/** Project（§5.1：id, name, mode, scope, created_at, config_version） */
export function project(input) {
  const errors = []
  if (!isObject(input)) return fail(['project 必须是对象'])
  requireVersion(input, errors)
  if (!nonEmpty(input.id)) errors.push('缺少 id')
  if (!nonEmpty(input.name)) errors.push('缺少 name')
  if (!['clean-room', 'deep'].includes(input.mode)) errors.push('mode 必须是 clean-room 或 deep')
  if (!isObject(input.scope)) errors.push('scope 必须是对象（授权范围）')
  if (!nonEmpty(input.created_at)) errors.push('缺少 created_at')
  if (!nonEmpty(input.config_version)) errors.push('缺少 config_version')
  if (errors.length > 0) return fail(errors)

  return pass({
    schema_version: SCHEMA_VERSION,
    id: input.id,
    name: input.name.trim(),
    mode: input.mode,
    scope: input.scope,
    created_at: input.created_at,
    config_version: input.config_version,
  })
}

/** Task（§5.1：id, project_id, type, status, plan_hash, started_at, ended_at） */
export function task(input) {
  const errors = []
  if (!isObject(input)) return fail(['task 必须是对象'])
  requireVersion(input, errors)
  if (!nonEmpty(input.id)) errors.push('缺少 id')
  if (!nonEmpty(input.project_id)) errors.push('缺少 project_id')
  if (!nonEmpty(input.type)) errors.push('缺少 type')
  if (!TASK_STATUSES.includes(input.status)) errors.push(`status 必须是 ${TASK_STATUSES.join(' / ')}`)
  if (input.plan_hash !== undefined && input.plan_hash !== null && !nonEmpty(input.plan_hash)) {
    errors.push('plan_hash 给了就必须是非空字符串')
  }
  if (errors.length > 0) return fail(errors)

  return pass({
    schema_version: SCHEMA_VERSION,
    id: input.id,
    project_id: input.project_id,
    type: input.type,
    status: input.status,
    plan_hash: nonEmpty(input.plan_hash) ? input.plan_hash : null,
    started_at: nonEmpty(input.started_at) ? input.started_at : null,
    ended_at: nonEmpty(input.ended_at) ? input.ended_at : null,
  })
}

/** Run（§5.1：id, task_id, attempt, environment, tool_versions） */
export function run(input) {
  const errors = []
  if (!isObject(input)) return fail(['run 必须是对象'])
  requireVersion(input, errors)
  if (!nonEmpty(input.id)) errors.push('缺少 id')
  if (!nonEmpty(input.task_id)) errors.push('缺少 task_id')
  if (!Number.isInteger(input.attempt) || input.attempt < 1) errors.push('attempt 必须是 >=1 的整数')
  if (!isObject(input.environment)) errors.push('environment 必须是对象')
  if (!isObject(input.tool_versions)) errors.push('tool_versions 必须是对象')
  if (errors.length > 0) return fail(errors)

  return pass({
    schema_version: SCHEMA_VERSION,
    id: input.id,
    task_id: input.task_id,
    attempt: input.attempt,
    environment: input.environment,
    tool_versions: input.tool_versions,
  })
}

/** Evidence（§5.2 + §5.3 分状态强约束） */
export function evidence(input) {
  const errors = []
  if (!isObject(input)) return fail(['evidence 必须是对象'])
  requireVersion(input, errors)

  if (!nonEmpty(input.id)) errors.push('缺少 id')
  if (!nonEmpty(input.claim)) errors.push('缺少 claim')
  if (!EVIDENCE_STATUSES.includes(input.status)) errors.push(`status 必须是 ${EVIDENCE_STATUSES.join(' / ')}`)
  if (!isObject(input.source) || !nonEmpty(input.source.product)) errors.push('source.product 不能为空')
  if (!nonEmpty(input.timestamp)) errors.push('缺少 timestamp')
  if (!Array.isArray(input.limitations)) errors.push('limitations 必须是数组')
  if (input.scope !== undefined && !Array.isArray(input.scope)) errors.push('scope 必须是数组')
  if (input.related_task_ids !== undefined && !Array.isArray(input.related_task_ids)) errors.push('related_task_ids 必须是数组')
  if (input.revision !== undefined && (!Number.isSafeInteger(input.revision) || input.revision < 1)) {
    errors.push('revision 必须是正整数')
  }
  if (input.confidence !== undefined &&
      !((typeof input.confidence === 'number' && Number.isFinite(input.confidence) &&
          input.confidence >= 0 && input.confidence <= 1) ||
        (typeof input.confidence === 'string' && input.confidence.trim() !== ''))) {
    errors.push('confidence 必须是 0-1 的数字或非空字符串')
  }
  for (const field of ['source_type', 'source_artifact_id', 'source_hash', 'claim_type', 'agent_run_id']) {
    if (input[field] !== undefined && !nonEmpty(input[field])) errors.push(`${field} 给了就必须是非空字符串`)
  }

  if (input.status === 'OBSERVED' && !nonEmpty(input.location?.path) && !nonEmpty(input.raw_reference)) {
    errors.push('OBSERVED 必须有 location.path 或 raw_reference（直接观测/原始记录）')
  }
  if (input.status === 'DERIVED') {
    if (!Array.isArray(input.related_evidence) || input.related_evidence.length === 0) errors.push('DERIVED 必须列出 related_evidence')
    if (!nonEmpty(input.derivation)) errors.push('DERIVED 必须说明 derivation')
  }
  if (input.status === 'INFERRED') {
    if (!nonEmpty(input.inference_basis)) errors.push('INFERRED 必须说明 inference_basis')
    if (!Array.isArray(input.alternatives) || input.alternatives.length === 0) errors.push('INFERRED 必须列出 alternatives')
    if (!Array.isArray(input.verification) || input.verification.length === 0) errors.push('INFERRED 必须给出 verification')
  }
  if (input.status === 'UNKNOWN' && !nonEmpty(input.missing)) {
    errors.push('UNKNOWN 必须说明 missing（缺什么证据），不得推断为安全或恶意')
  }
  if (errors.length > 0) return fail(errors)

  return pass({
    schema_version: SCHEMA_VERSION,
    id: input.id,
    project_id: input.project_id ?? null,
    run_id: input.run_id ?? null,
    source: {
      product: input.source.product,
      adapter: input.source.adapter ?? null,
      tool_version: input.source.tool_version ?? null,
    },
    evidence_type: input.evidence_type ?? 'observation',
    claim: input.claim.trim(),
    status: input.status,
    timestamp: input.timestamp,
    ...(isObject(input.location) ? { location: input.location } : {}),
    ...(nonEmpty(input.raw_reference) ? { raw_reference: input.raw_reference } : {}),
    limitations: input.limitations,
    related_evidence: Array.isArray(input.related_evidence) ? input.related_evidence : [],
    ...(nonEmpty(input.derivation) ? { derivation: input.derivation } : {}),
    ...(nonEmpty(input.inference_basis) ? { inference_basis: input.inference_basis } : {}),
    ...(Array.isArray(input.alternatives) ? { alternatives: input.alternatives } : {}),
    ...(Array.isArray(input.verification) ? { verification: input.verification } : {}),
    ...(nonEmpty(input.missing) ? { missing: input.missing } : {}),
    ...(nonEmpty(input.kind) ? { kind: input.kind } : {}),
    ...(nonEmpty(input.source_ref) ? { source_ref: input.source_ref } : {}),
    ...(nonEmpty(input.collected_at) ? { collected_at: input.collected_at } : {}),
    ...(Array.isArray(input.scope) ? { scope: input.scope } : {}),
    ...(Array.isArray(input.related_task_ids) ? { related_task_ids: input.related_task_ids } : {}),
    ...(nonEmpty(input.expires_at) ? { expires_at: input.expires_at } : {}),
    ...(nonEmpty(input.supersedes) ? { supersedes: input.supersedes } : {}),
    ...(Number.isSafeInteger(input.revision) ? { revision: input.revision } : {}),
    ...(nonEmpty(input.content_hash) ? { content_hash: input.content_hash } : {}),
    ...(nonEmpty(input.source_type) ? { source_type: input.source_type } : {}),
    ...(nonEmpty(input.source_artifact_id) ? { source_artifact_id: input.source_artifact_id } : {}),
    ...(nonEmpty(input.source_hash) ? { source_hash: input.source_hash } : {}),
    ...(nonEmpty(input.claim_type) ? { claim_type: input.claim_type } : {}),
    ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
    ...(nonEmpty(input.agent_run_id) ? { agent_run_id: input.agent_run_id } : {}),
  })
}

/** Knowledge entity (FORGE 2.0 §7): project-scoped, append-only knowledge items. */
export function knowledge(input) {
  const errors = []
  if (!isObject(input)) return fail(['knowledge 必须是对象'])
  requireVersion(input, errors)
  if (!nonEmpty(input.id)) errors.push('缺少 id')
  if (!nonEmpty(input.project_id)) errors.push('缺少 project_id')
  if (!nonEmpty(input.kind)) errors.push('缺少 kind')
  if (!nonEmpty(input.title)) errors.push('缺少 title')
  if (!nonEmpty(input.content)) errors.push('缺少 content')
  if (!nonEmpty(input.created_at)) errors.push('缺少 created_at')
  if (input.tags !== undefined && !Array.isArray(input.tags)) errors.push('tags 必须是数组')
  if (input.source_evidence_ids !== undefined && !Array.isArray(input.source_evidence_ids)) {
    errors.push('source_evidence_ids 必须是数组')
  }
  if (input.relationships !== undefined && !Array.isArray(input.relationships)) errors.push('relationships 必须是数组')
  if (input.revision !== undefined && (!Number.isSafeInteger(input.revision) || input.revision < 1)) {
    errors.push('revision 必须是正整数')
  }
  if (input.confidence !== undefined &&
      !((typeof input.confidence === 'number' && Number.isFinite(input.confidence) &&
          input.confidence >= 0 && input.confidence <= 1) ||
        (typeof input.confidence === 'string' && input.confidence.trim() !== ''))) {
    errors.push('confidence 必须是 0-1 的数字或非空字符串')
  }
  if (errors.length > 0) return fail(errors)
  return pass({
    schema_version: SCHEMA_VERSION,
    id: input.id,
    project_id: input.project_id,
    kind: input.kind.trim(),
    title: input.title.trim(),
    content: input.content,
    tags: Array.isArray(input.tags) ? [...input.tags] : [],
    source_evidence_ids: Array.isArray(input.source_evidence_ids) ? [...input.source_evidence_ids] : [],
    relationships: Array.isArray(input.relationships) ? [...input.relationships] : [],
    confidence: input.confidence ?? null,
    status: nonEmpty(input.status) ? input.status : 'active',
    created_at: input.created_at,
    updated_at: nonEmpty(input.updated_at) ? input.updated_at : input.created_at,
    revision: Number.isSafeInteger(input.revision) ? input.revision : 1,
    ...(nonEmpty(input.supersedes) ? { supersedes: input.supersedes } : {}),
    ...(nonEmpty(input.agent_run_id) ? { agent_run_id: input.agent_run_id } : {}),
    ...(nonEmpty(input.source_ref) ? { source_ref: input.source_ref } : {}),
  })
}

/** Artifact（§5.1：id, project_id, sha256, kind, size, created_at） */
export function artifact(input) {
  const errors = []
  if (!isObject(input)) return fail(['artifact 必须是对象'])
  requireVersion(input, errors)
  if (!nonEmpty(input.id)) errors.push('缺少 id')
  if (!nonEmpty(input.project_id)) errors.push('缺少 project_id')
  if (typeof input.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(input.sha256)) errors.push('sha256 必须是 64 位小写十六进制')
  if (!nonEmpty(input.kind)) errors.push('缺少 kind')
  if (!Number.isInteger(input.size) || input.size < 0) errors.push('size 必须是非负整数')
  if (!nonEmpty(input.created_at)) errors.push('缺少 created_at')
  if (errors.length > 0) return fail(errors)

  return pass({
    schema_version: SCHEMA_VERSION,
    id: input.id,
    project_id: input.project_id,
    sha256: input.sha256,
    kind: input.kind,
    size: input.size,
    created_at: input.created_at,
  })
}

/** Report（规格 §10.3「报告不得把推测写成事实」+ 十一项内容） */
export const REPORT_SECTIONS = Object.freeze([
  'subject', 'hash', 'tool_versions', 'analyzed_at', 'scope',
  'rules', 'findings', 'evidence', 'remediation', 'unanalyzed', 'false_positives',
])

export function report(input) {
  const errors = []
  if (!isObject(input)) return fail(['report 必须是对象'])
  requireVersion(input, errors)

  for (const section of REPORT_SECTIONS) {
    if (input[section] === undefined) errors.push(`缺少报告小节：${section}`)
  }
  if (Array.isArray(input.findings)) {
    for (const [index, finding] of input.findings.entries()) {
      if (!isObject(finding)) { errors.push(`findings[${index}] 必须是对象`); continue }
      if (!Array.isArray(finding.evidence_ids) || finding.evidence_ids.length === 0) {
        errors.push(`findings[${index}] 没有证据引用：规格禁止把推测写成事实`)
      }
      if (!EVIDENCE_STATUSES.includes(finding.status)) {
        errors.push(`findings[${index}].status 必须是 ${EVIDENCE_STATUSES.join(' / ')}`)
      }
    }
  } else {
    errors.push('findings 必须是数组')
  }
  if (errors.length > 0) return fail(errors)

  return pass({ schema_version: SCHEMA_VERSION, ...input })
}
