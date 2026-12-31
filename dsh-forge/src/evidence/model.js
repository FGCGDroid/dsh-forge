/**
 * Canonical Evidence 2.0 projection.
 *
 * The SQLite ledger keeps its append-only storage shape for backwards
 * compatibility. This module projects a ledger entry into the unified data
 * model fields requested by FORGE 2.0. It never invents confidence or
 * verification: absent values stay null and `verified` is true only when an
 * independent confirmation exists (trustLevel === 'validated').
 */

export function canonicalEvidence(entry) {
  if (entry === null || typeof entry !== 'object') throw new TypeError('Evidence entry is required')
  const evidence = entry.evidence ?? entry.record?.evidence
  if (evidence === null || typeof evidence !== 'object') throw new TypeError('Evidence record is required')
  const artifactHash = typeof entry.artifactHash === 'string' ? entry.artifactHash : null
  const trustLevel = typeof entry.trustLevel === 'string' ? entry.trustLevel : null
  return {
    schema_version: '1.0',
    evidence_id: evidence.id ?? null,
    project_id: evidence.project_id ?? null,
    source_type: evidence.source_type ?? evidence.source?.product ?? null,
    source_artifact_id: evidence.source_artifact_id ?? artifactHash,
    source_hash: evidence.source_hash ?? evidence.content_hash ?? artifactHash,
    evidence_type: evidence.evidence_type ?? evidence.kind ?? 'observation',
    claim_type: evidence.claim_type ?? evidence.kind ?? null,
    confidence: evidence.confidence ?? null,
    created_at: evidence.timestamp ?? evidence.collected_at ?? null,
    agent_run_id: evidence.agent_run_id ?? evidence.run_id ?? null,
    relationships: Array.isArray(evidence.related_evidence) ? [...evidence.related_evidence] : [],
    verified: trustLevel === 'validated',
    status: evidence.status ?? null,
    claim: evidence.claim ?? null,
    source: evidence.source ?? null,
    limitations: Array.isArray(evidence.limitations) ? [...evidence.limitations] : [],
    visibility: entry.visibility ?? null,
    trust_level: trustLevel,
    revision: Number.isSafeInteger(evidence.revision) ? evidence.revision : 1,
  }
}

export default canonicalEvidence
