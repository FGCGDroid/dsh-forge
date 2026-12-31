import { randomUUID } from 'node:crypto'
import { withTimeout } from '../security/limits.js'
import { validateJsonSchema } from './schema-validate.js'

const schemaObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const checkInput = (op, input) => (op.validateInput ? op.validateInput(input) === true : true) &&
  (op.inputSchema === undefined || validateJsonSchema(op.inputSchema, input).ok)
const checkOutput = (op, output) => (op.validateOutput ? op.validateOutput(output) === true : true) &&
  (op.outputSchema === undefined || validateJsonSchema(op.outputSchema, output).ok)

/**
 * Bridge explicitly configured REA operations through the calling Agent's
 * scoped DSH tool registry. The host supplies validation and authorization.
 */
export function createDshReaProvider({ tools, agent, operations, authorize, timeoutMs = 60000 }) {
  if (!agent || typeof tools?.get !== 'function' || typeof tools.execute !== 'function' || typeof authorize !== 'function' ||
      !Array.isArray(operations) || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) {
    throw new Error('Scoped DSH tools, operations and authorization are required')
  }
  const byCapability = new Map()
  for (const op of operations) {
    if (!op || typeof op.capability !== 'string' || !op.capability ||
        typeof op.tool !== 'string' || !op.tool.startsWith('mcp__rea__') ||
        byCapability.has(op.capability) ||
        (op.inputSchema !== undefined && !schemaObject(op.inputSchema)) ||
        (op.outputSchema !== undefined && !schemaObject(op.outputSchema)) ||
        (op.validateInput !== undefined && typeof op.validateInput !== 'function') ||
        (op.validateOutput !== undefined && typeof op.validateOutput !== 'function') ||
        (typeof op.validateInput !== 'function' && op.inputSchema === undefined) ||
        (typeof op.validateOutput !== 'function' && op.outputSchema === undefined)) {
      throw new Error('Invalid REA operation')
    }
    byCapability.set(op.capability, op)
  }
  return {
    id: 'dsh-rea',
    capabilities: [...byCapability.keys()],
    healthCheck() {
      return [...byCapability.values()].map(op => ({ capability: op.capability, available: !!tools.get(op.tool, agent) }))
    },
    async analyze(capability, input, { signal } = {}) {
      const op = byCapability.get(capability)
      if (!op || !(await checkInput(op, input))) throw new Error('Invalid REA input')
      if (await authorize({ capability, tool: op.tool, input, agent }) !== true) throw new Error('REA operation denied')
      if (!tools.get(op.tool, agent)) throw new Error('REA tool unavailable in agent scope')
      if (signal?.aborted) throw new Error('REA operation aborted')
      return withTimeout(async timeoutSignal => {
        const activeSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
        const callId = 'forge-' + randomUUID()
        // Dispatch through DSH so its tool guards and output schema remain active.
        const batch = await tools.execute({ agent, signal: activeSignal, calls: [
          { type: 'tool-call', id: callId, name: op.tool, arguments: JSON.stringify(input) },
        ] })
        const result = batch.results?.find(item => item.callId === callId)?.result
        if (!result || result.isError !== false) throw new Error('REA tool execution failed')
        const output = result.value
        if (activeSignal.aborted) throw new Error('REA operation aborted')
        if (!(await checkOutput(op, output))) throw new Error('Invalid REA output')
        return output
      }, { timeoutMs, label: op.tool })
    },
  }
}
