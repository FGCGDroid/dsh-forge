import { createHash } from 'node:crypto'
import { loadEvidence, validateEvidence } from '../engines/craft/evidence.js'

/**
 * Import Craft file evidence (investigation/evidence.jsonl) into the SQLite
 * evidence ledger without modifying the Craft project files. Records retain
 * their source, environment and limitations; malformed or dangling records are
 * reported instead of silently accepted.
 */
export async function importCraftEvidence({ project, root, store, ledger, meta = {} }) {
  if (typeof project !== 'string' || project.trim() === '') throw new Error('project is required')
  if (typeof root !== 'string' || root.trim() === '') throw new Error('root is required')
  if (!store || typeof store.putArtifact !== 'function') throw new Error('A durable store is required')
  if (!ledger || typeof ledger.append !== 'function' || typeof ledger.get !== 'function') {
    throw new Error('An evidence ledger is required')
  }
  const loaded = await loadEvidence(root)
  const imported = []
  const skipped = []
  const superseded = []
  const errors = []
  let pending = []
  if (loaded.malformed > 0) {
    errors.push({ id: null, errors: [`Craft evidence file has ${loaded.malformed} malformed line(s)`] })
  }
  for (const record of loaded.records) {
    const checked = validateEvidence(record)
    if (!checked.ok) {
      errors.push({ id: typeof record?.id === 'string' ? record.id : null, errors: checked.errors })
      continue
    }
    pending.push(record)
  }
  // Multiple passes make the bridge independent of JSONL ordering when a
  // DERIVED record references a parent that appears later in the file.
  let progress = true
  while (pending.length > 0 && progress) {
    progress = false
    const next = []
    for (const record of pending) {
      const missingParents = (record.related_evidence ?? []).filter((id) => {
        try { ledger.latest(project, id); return false } catch { return true }
      })
      if (missingParents.length > 0) {
        next.push(record)
        continue
      }
      try {
        const rawRecord = JSON.stringify(record)
        const artifactHash = createHash('sha256').update(rawRecord).digest('hex')
        let latest = null
        try { latest = ledger.latest(project, record.id) } catch { /* first import */ }
        let target = record
        if (latest !== null) {
          const chain = ledger.revisions(project, latest.evidence.id)
          if (chain.some((entry) => entry.artifactHash === artifactHash)) {
            skipped.push(record.id)
            progress = true
            continue
          }
          const nextRevision = (latest.evidence.revision ?? 1) + 1
          target = {
            ...record,
            id: `${record.id}#r${nextRevision}-${artifactHash.slice(0, 8)}`,
            supersedes: latest.evidence.id,
          }
          superseded.push({ id: record.id, from: latest.evidence.id, to: target.id })
        }
        store.putArtifact(project, rawRecord, 'application/json', meta)
        const visibility = target.status === 'DERIVED' ? 'derived' : 'internal-analysis'
        ledger.append(project, {
          ...target,
          project_id: project,
          kind: record.evidence_type ?? record.kind ?? 'observation',
          source_ref: record.location?.path ?? record.raw_reference ?? null,
          collected_at: record.timestamp,
          scope: Array.isArray(record.scope) ? record.scope : ['craft'],
          content_hash: artifactHash,
        }, { visibility, artifactHash, ...meta })
        imported.push(target.id)
        progress = true
      } catch (error) {
        errors.push({ id: record.id, errors: [error instanceof Error ? error.message : String(error)] })
      }
    }
    pending = next
  }
  for (const record of pending) {
    errors.push({ id: record.id, errors: ['Evidence parents are missing or cyclic; record was not imported'] })
  }
  return {
    ok: errors.length === 0,
    present: loaded.present,
    imported,
    skipped,
    superseded,
    malformed: loaded.malformed,
    errors,
  }
}
