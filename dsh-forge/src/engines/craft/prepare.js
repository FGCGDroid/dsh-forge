import { createBuildContract } from '../../evidence/build-contract.js'
import { validateRequirements } from './requirements.js'
import { validatePlan } from './plan.js'
import { validateSpec } from './spec.js'

/** Validate a specification against the permitted evidence before any build step. */
export function prepareCraft({ ledger, project, mode, authorization, rules, requirements, plan, specText }) {
  const contract = createBuildContract({ ledger, project, mode, authorization, rules })
  const ids = contract.evidence.map(item => item.id)
  const checks = {
    requirements: validateRequirements(requirements),
    plan: validatePlan(plan),
    spec: validateSpec(specText, { evidenceIds: ids }),
  }
  const ready = checks.requirements.canProceed === true && checks.plan.ok === true && checks.spec.ok === true
  return { ready, checks, contract }
}
