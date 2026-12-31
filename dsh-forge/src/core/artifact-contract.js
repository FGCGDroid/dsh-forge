/**
 * Cross-engine structured Artifact Contract (FORGE 2.0 §5).
 *
 * Every workflow task output produced through the Forge runtime carries this
 * contract beside its payload. Craft/REA/adapter results therefore expose the
 * same producer, inputs, evidence binding, structured build contract,
 * collected artifacts, verification record and output digest.
 */

import { createHash } from 'node:crypto'

export const ARTIFACT_CONTRACT_SCHEMA_VERSION = '1.0'
export const ARTIFACT_CONTRACT_KIND = 'forge.artifact.contract'

const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''

function inferEngine({ adapterName, task, buildContractHash }) {
  if (nonEmpty(task?.engine)) return task.engine
  if (buildContractHash || task?.buildContract) return 'craft'
  if (adapterName === 'dsh-native') return 'dsh-native'
  if (nonEmpty(adapterName) && /(^|[-_])rea([-_]|$)/i.test(adapterName)) return 'rea'
  if (['triage', 'analysis', 'function-analysis', 'reference-analysis', 'call-graph', 'deep-coverage',
    'feature-trace', 'runtime-analysis', 'protocol-analysis'].includes(task?.stage)) return 'rea'
  return 'adapter'
}

function describeArtifacts(items) {
  if (!Array.isArray(items)) return []
  return items
    .filter((item) => item && typeof item === 'object' && item.content !== undefined)
    .map((item) => {
      const bytes = Buffer.from(item.content)
      return {
        ...(nonEmpty(item.name) ? { name: item.name.trim() } : {}),
        hash: sha256(bytes), mediaType: nonEmpty(item.mediaType) ? item.mediaType.trim() : 'application/octet-stream',
        size: bytes.length,
      }
    })
}

/**
 * @param {object} input
 * @returns {object} canonical Artifact Contract including its own digest
 */
export function createArtifactContract({
  workflowId, projectId, task, adapterName, inputs = {}, output,
  collectedArtifacts = [], verification = null,
} = {}) {
  if (!nonEmpty(workflowId) || !nonEmpty(projectId) || !nonEmpty(task?.id)) {
    throw new Error('workflowId, projectId and task.id are required for an artifact contract')
  }
  if (output === undefined) throw new Error('output is required for an artifact contract')
  const outputBytes = Buffer.from(JSON.stringify(output))
  const buildContractHash = typeof inputs.buildContractHash === 'string' ? inputs.buildContractHash : null
  const evidenceIds = Array.isArray(inputs.evidenceIds)
    ? inputs.evidenceIds.filter(nonEmpty).map((id) => id.trim())
    : []
  const contract = {
    schema_version: ARTIFACT_CONTRACT_SCHEMA_VERSION,
    kind: ARTIFACT_CONTRACT_KIND,
    contract_version: '1.0',
    producer: {
      engine: inferEngine({ adapterName, task, buildContractHash }),
      stage: task.stage ?? null,
      role: task.role ?? null,
      adapter: adapterName ?? null,
      attempt: Number.isSafeInteger(task.attempt) ? task.attempt : null,
      ...(nonEmpty(task.runId) ? { execution_id: task.runId } : {}),
    },
    subject: {
      workflow_id: workflowId,
      project_id: projectId,
      task_id: task.id,
      correlation_id: task.correlationId ?? null,
      plan_revision: Number.isSafeInteger(inputs.planRevision) ? inputs.planRevision : null,
    },
    inputs: {
      evidence_binding_digest: nonEmpty(inputs.evidenceBindingDigest) ? inputs.evidenceBindingDigest : null,
      evidence_ids: evidenceIds,
      spec_ref: inputs.specRef ?? null,
      build_contract_hash: buildContractHash,
    },
    output: {
      hash: sha256(outputBytes),
      media_type: 'application/json',
      size: outputBytes.length,
    },
    artifacts: describeArtifacts(collectedArtifacts),
    verification: verification && typeof verification === 'object' ? {
      verifier: verification.verifier ?? null,
      independent: verification.independent === true,
      checks: Array.isArray(verification.checks) ? verification.checks.filter(nonEmpty) : [],
    } : null,
    ...(task.buildContract !== undefined ? {
      craft: {
        build_contract_hash: buildContractHash,
        build_contract: task.buildContract,
      },
    } : {}),
  }
  return { ...contract, digest: sha256(Buffer.from(JSON.stringify(contract))) }
}

/** Verify contract identity and digest; does not re-validate the task payload. */
export function validateArtifactContract(contract) {
  if (!contract || typeof contract !== 'object' || Array.isArray(contract)) {
    return { ok: false, errors: ['contract must be an object'] }
  }
  const errors = []
  if (contract.schema_version !== ARTIFACT_CONTRACT_SCHEMA_VERSION) errors.push('unsupported contract schema_version')
  if (contract.kind !== ARTIFACT_CONTRACT_KIND) errors.push('unexpected contract kind')
  if (typeof contract.digest !== 'string' || !/^[a-f0-9]{64}$/.test(contract.digest)) errors.push('missing digest')
  if (errors.length === 0) {
    const { digest, ...base } = contract
    if (sha256(Buffer.from(JSON.stringify(base))) !== digest) errors.push('contract digest mismatch')
  }
  return { ok: errors.length === 0, errors }
}

export default createArtifactContract
