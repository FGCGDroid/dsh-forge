/** Produce a narrow handoff. Call only from a trusted orchestrator. */
export function createBuildContract({ ledger, project, mode, rules, authorization }) {
  if (!['clean-room', 'deep'].includes(mode)) throw new Error('Explicit mode required')
  if (mode === 'deep' && !(authorization?.project === project && authorization?.allowInternalAnalysis === true)) {
    throw new Error('Deep mode requires project authorization')
  }
  if (!Array.isArray(rules) || !rules.length) throw new Error('Rules required')
  const collected = new Map()
  function collect(id, visiting = new Set()) {
    if (collected.has(id)) return
    if (visiting.has(id)) throw new Error('Evidence cycle')
    visiting.add(id)
    const entry = ledger.get(project, id)
    const { evidence, visibility } = entry
    if (!['OBSERVED', 'DERIVED'].includes(evidence.status)) throw new Error('Unverified evidence cannot establish a build rule')
    if (mode === 'clean-room' && !['public-observation', 'user-requirement', 'derived'].includes(visibility)) {
      throw new Error(`Clean-room boundary violation: ${id}`)
    }
    for (const parent of evidence.related_evidence) collect(parent, visiting)
    visiting.delete(id)
    collected.set(id, { id, status: evidence.status, claim: evidence.claim, limitations: evidence.limitations })
  }
  const checked = rules.map(rule => {
    if (typeof rule?.text !== 'string' || !rule.text.trim() || !Array.isArray(rule.evidenceIds) || !rule.evidenceIds.length) {
      throw new Error('Each rule requires text and evidence IDs')
    }
    for (const id of rule.evidenceIds) {
      collect(id)
      if (!['OBSERVED', 'DERIVED'].includes(collected.get(id).status)) throw new Error('Unverified evidence cannot establish a build rule')
    }
    return { text: rule.text.trim(), evidenceIds: [...new Set(rule.evidenceIds)] }
  })
  return { schema_version: '1.0', project, mode, rules: checked, evidence: [...collected.values()] }
}
