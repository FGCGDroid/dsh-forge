import { randomUUID } from 'node:crypto'
import { withTimeout } from '../security/limits.js'
import { validateJsonSchema } from './schema-validate.js'

const REA_TOOL_PREFIX = 'mcp__rea__'
const schemaObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const publicReaTool = (name) => typeof name === 'string' && name.trim() !== ''
  ? (name.trim().startsWith(REA_TOOL_PREFIX) ? name.trim() : `${REA_TOOL_PREFIX}${name.trim()}`)
  : ''
const checkInput = (op, input) => (op.validateInput ? op.validateInput(input) === true : true) &&
  (op.inputSchema === undefined || validateJsonSchema(op.inputSchema, input).ok)
const checkOutput = (op, output) => (op.validateOutput ? op.validateOutput(output) === true : true) &&
  (op.outputSchema === undefined || validateJsonSchema(op.outputSchema, output).ok)

/** Provider id used by the built-in adapter for the installed dsh-rea-workbench MCP tools. */
export const DSH_REA_WORKBENCH_ID = 'rea-workbench'

const readTool = (name) => ({ tool: `${REA_TOOL_PREFIX}${name}`, kind: 'read' })
const systemTool = (name) => ({ tool: `${REA_TOOL_PREFIX}${name}`, kind: 'system' })

/**
 * Capability -> concrete REA MCP tools available in the current DSH scope.
 * The first tool is the default; callers can choose another allowed tool with
 * `input.tool` (or the equivalent `{ tool, args }` form).
 */
export const DSH_REA_CAPABILITY_TOOLS = Object.freeze({
  'function-analysis': Object.freeze([
    readTool('analyze_function'), readTool('procedure_pseudo_code'), readTool('procedure_assembly'),
    readTool('procedure_info'), readTool('list_procedures'), readTool('search_procedures'),
    readTool('batch_decompile'),
  ]),
  'reference-analysis': Object.freeze([
    readTool('xrefs'), readTool('procedure_references'), readTool('procedure_callers'),
    readTool('procedure_callees'), readTool('find_xrefs_to_name'), readTool('resolve_native_call_targets'),
    readTool('trace_android_references'),
  ]),
  'call-graph': Object.freeze([
    readTool('get_call_graph'), readTool('trace_call_path'), readTool('procedure_callers'),
    readTool('procedure_callees'),
  ]),
  'deep-coverage': Object.freeze([
    readTool('evaluate_reconstruction_coverage'), readTool('batch_decompile'), readTool('list_procedures'),
    readTool('procedure_info'), readTool('analyze_function'),
  ]),
  'feature-trace': Object.freeze([
    readTool('trace_feature'), readTool('find_xrefs_to_name'), readTool('trace_call_path'),
  ]),
  'runtime-analysis': Object.freeze([
    readTool('list_frida_processes'), readTool('list_frida_devices'), readTool('frida_session_status'),
    readTool('list_adb_processes'), readTool('read_adb_logcat'), readTool('observe_native_ui'),
    systemTool('observe_native_calls'), systemTool('instrument_with_frida'), systemTool('start_frida_session'),
    systemTool('load_frida_script'), systemTool('resume_frida_session'), systemTool('unload_frida_script'),
    systemTool('start_rizin_debug_session'), systemTool('rizin_debug_command'),
    systemTool('start_gdb_session'), systemTool('gdb_console'), systemTool('capture_process_scenario'),
  ]),
})

const previewInput = (input) => {
  if (!schemaObject(input)) return input
  if (Object.keys(input).length === 1 && schemaObject(input.args) && input.tool === undefined) return input.args
  if (input.tool === undefined) return input
  const { tool: _tool, ...rest } = input
  if (Object.keys(rest).length === 1 && schemaObject(rest.args)) return rest.args
  return rest
}

const workbenchOperations = () => Object.entries(DSH_REA_CAPABILITY_TOOLS).map(([capability, routes]) => ({
  capability,
  tool: routes[0].tool,
  allowedTools: routes.map((route) => route.tool),
  inputSchema: { type: 'object' },
  outputSchema: {},
  prepareInput: previewInput,
}))

/**
 * Bridge explicitly configured REA operations through the calling Agent's
 * scoped DSH tool registry. The host supplies validation and authorization.
 *
 * `agent` is the legacy fixed-scope form. New code may pass `agentFor(context)`
 * to resolve the calling Agent per invocation, which is required when one
 * provider serves several DSH sessions.
 */
export function createDshReaProvider({
  tools, agent, agentFor, operations, authorize, timeoutMs = 60000, id = 'dsh-rea',
} = {}) {
  if ((agent === undefined && typeof agentFor !== 'function') ||
      typeof tools?.get !== 'function' || typeof tools.execute !== 'function' ||
      typeof authorize !== 'function' || !Array.isArray(operations) || typeof id !== 'string' || id.trim() === '' ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) {
    throw new Error('Scoped DSH tools, operations and authorization are required')
  }
  const byCapability = new Map()
  for (const op of operations) {
    if (!op || typeof op.capability !== 'string' || !op.capability ||
        typeof op.tool !== 'string' || !op.tool.startsWith(REA_TOOL_PREFIX) ||
        byCapability.has(op.capability) ||
        (op.inputSchema !== undefined && !schemaObject(op.inputSchema)) ||
        (op.outputSchema !== undefined && !schemaObject(op.outputSchema)) ||
        (op.validateInput !== undefined && typeof op.validateInput !== 'function') ||
        (op.validateOutput !== undefined && typeof op.validateOutput !== 'function') ||
        (typeof op.validateInput !== 'function' && op.inputSchema === undefined) ||
        (typeof op.validateOutput !== 'function' && op.outputSchema === undefined) ||
        (op.prepareInput !== undefined && typeof op.prepareInput !== 'function')) {
      throw new Error('Invalid REA operation')
    }
    const allowedTools = op.allowedTools === undefined ? [op.tool] : op.allowedTools
    if (!Array.isArray(allowedTools) || allowedTools.length === 0 ||
        allowedTools.some((name) => typeof name !== 'string' || !name.startsWith(REA_TOOL_PREFIX)) ||
        !allowedTools.includes(op.tool)) {
      throw new Error('Invalid REA operation tool allow-list')
    }
    byCapability.set(op.capability, { ...op, allowedTools: [...new Set(allowedTools)] })
  }
  if (byCapability.size === 0) throw new Error('Invalid REA operation')
  const resolveAgent = (options = {}) => {
    const derived = typeof agentFor === 'function' ? agentFor(options.context, options) : undefined
    return derived ?? options.agent ?? agent
  }
  return {
    id: id.trim(),
    capabilities: [...byCapability.keys()],
    healthCheck(options = {}) {
      const scope = resolveAgent(options)
      return [...byCapability.values()].map((op) => {
        let availableTools = []
        try {
          availableTools = op.allowedTools.filter((name) => tools.get(name, scope) !== undefined)
        } catch { /* unavailable scope remains unhealthy */ }
        return { capability: op.capability, available: availableTools.length > 0, tools: availableTools }
      })
    },
    async analyze(capability, input, options = {}) {
      const op = byCapability.get(capability)
      if (!op) throw new Error('Unsupported REA capability')
      const sourceInput = input ?? {}
      let selected = op.tool
      if (schemaObject(sourceInput) && typeof sourceInput.tool === 'string' && sourceInput.tool.trim() !== '') {
        selected = publicReaTool(sourceInput.tool)
      }
      if (!op.allowedTools.includes(selected)) {
        throw new Error(`Unsupported REA tool for ${capability}: ${selected}`)
      }
      const args = typeof op.prepareInput === 'function' ? op.prepareInput(sourceInput, selected) : sourceInput
      if (!(await checkInput(op, args))) throw new Error('Invalid REA input')
      const scope = resolveAgent(options)
      if (await authorize({ capability, tool: selected, input: args, agent: scope }) !== true) {
        throw new Error('REA operation denied')
      }
      if (!tools.get(selected, scope)) throw new Error(`REA tool unavailable in agent scope: ${selected}`)
      if (options.signal?.aborted) throw new Error('REA operation aborted')
      return withTimeout(async timeoutSignal => {
        const activeSignal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal
        const callId = 'forge-' + randomUUID()
        // Dispatch through DSH so its tool guards, approval and output schema remain active.
        const batch = await tools.execute({
          ...(scope === undefined ? {} : { agent: scope }),
          signal: activeSignal,
          calls: [{ type: 'tool-call', id: callId, name: selected, arguments: JSON.stringify(args) }],
        })
        const result = batch.results?.find(item => item.callId === callId)?.result
        if (!result || result.isError !== false) {
          const detail = typeof result?.error?.message === 'string' ? `: ${result.error.message}` : ''
          throw new Error(`REA tool execution failed${detail}`)
        }
        const output = result.value
        if (activeSignal.aborted) throw new Error('REA operation aborted')
        if (!(await checkOutput(op, output))) throw new Error('Invalid REA output')
        return output
      }, { timeoutMs: options.timeoutMs ?? timeoutMs, label: selected })
    },
  }
}

/**
 * Built-in provider for the currently installed dsh-rea-workbench MCP tools.
 * It is read-only by default: callers may select another allowed tool via
 * `input.tool`; write/system tools still require the host `reaAuthorizer` and
 * the workbench's own guard/creative-mode authorization.
 */
export function createDshReaWorkbenchProvider({ tools, agent, agentFor, authorize, timeoutMs = 60000 } = {}) {
  return createDshReaProvider({
    id: DSH_REA_WORKBENCH_ID,
    tools,
    ...(agent === undefined ? {} : { agent }),
    ...(agentFor === undefined ? {} : { agentFor }),
    operations: workbenchOperations(),
    authorize: typeof authorize === 'function' ? authorize : async () => true,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  })
}

/**
 * Default authorizer used only when the built-in workbench provider is
 * auto-registered and the host did not provide `reaAuthorizer`.
 * Read-only mapped tools and bounded local analysis are allowed; write/system
 * tools and other providers are denied.
 */
export function createDefaultDshReaAuthorizer({ providerId = DSH_REA_WORKBENCH_ID } = {}) {
  if (typeof providerId !== 'string' || providerId.trim() === '') throw new Error('A provider id is required')
  return async (request = {}) => {
    const routes = DSH_REA_CAPABILITY_TOOLS[request.capability]
    if (request.providerId !== undefined && request.providerId !== null && request.providerId !== providerId) {
      return false
    }
    if (!routes) {
      // Local implementation route (no external provider selected).
      return request.providerId === undefined || request.providerId === null
    }
    const input = schemaObject(request.input) ? request.input : {}
    const selected = typeof input.tool === 'string' && input.tool.trim() !== ''
      ? publicReaTool(input.tool) : routes[0].tool
    return routes.find((route) => route.tool === selected)?.kind === 'read'
  }
}
