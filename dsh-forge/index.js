/**
 * 深锻合集插件（`dsh-forge`）—— V2.0 规格 §3.2 的汇总层。
 *
 * 它做什么：
 *   · 提供一个预置（`forge` / 深锻·合集），把 REA Workbench 2.0 与 Craft Anything Mode 2.0
 *     放进同一个会话（两个产品各自安装，本插件不复制它们的代码）
 *   · 提供 Shared Core 的**只读契约工具** `forge`：Schema 校验、任务状态机、
 *     策略判定与审批绑定、Adapter 清单登记、报告渲染
 *
 * 它不做什么（规格 §3.2 的边界 + §6.1 的诚实要求）：
 *   · 不内置或自动启动外部应用（Ghidra/JADX/Frida/Playwright 等仍为未实现的声明）；
 *     编排任务默认由 DSH 原生托管子智能体执行，宿主也可按 role 注册外部 Adapter
 *   · 不是沙箱：策略是决策层，真正的隔离必须由宿主/OS/容器提供
 *   · 旧 `forge` 契约工具仍使用进程内状态；编排工作流使用 SQLite 持久化
 */

import {
  SCHEMA_VERSION,
  EVIDENCE_STATUSES,
  TASK_STATUSES,
  ADAPTER_CAPABILITIES,
  ADAPTER_LIFECYCLE,
  REPORT_SECTIONS,
  artifact,
  evidence,
  project,
  report,
  run,
  task,
} from './src/core/schema.js'
import { randomUUID } from 'node:crypto'
import { createTaskState, isTerminal, recoverable, recordRun, transition } from './src/core/task.js'
import { DECISIONS, POLICY_ID, REGISTRY, RISK_LEVELS, decide, verifyApproval } from './src/security/policy.js'
import { PLANNED_ADAPTERS, createRegistry, validateManifest } from './src/adapters/registry.js'
import { buildReport, checkEvidenceRefs, renderMarkdown, renderReport, SUPPORTED_FORMATS } from './src/reports/report.js'
import { ForgeService } from './src/orchestration/forge-service.js'
import { createDshNativeAdapter } from './src/orchestration/dsh-native.js'
import { ReaEngine, AnalysisProviders, reaToolDefinition } from './src/engines/rea/index.js'
import { createDshReaWorkbenchProvider, createDefaultDshReaAuthorizer } from './src/adapters/dsh-rea.js'
import {
  buildEngineTools as buildCraftEngineTools,
  exploreToolDefinition as craftExploreToolDefinition,
  checkpointToolDefinition as craftCheckpointToolDefinition,
  pipelineToolDefinition as craftPipelineToolDefinition,
  withSessionRoot as withCraftSessionRoot,
} from './src/engines/craft/index.js'
import { wrapTool as wrapCraftTool } from './src/engines/craft/boundary.js'

export { ForgeService, createDshNativeAdapter, ReaEngine, AnalysisProviders }

export const name = 'dsh-forge'

/** 需要 tools 服务才能注册工具 */
export const inject = ['tools']

export const TOOL_NAME = 'forge'

export const PRESET_ID = 'forge'

export const ORCHESTRATION_TOOL_NAMES = Object.freeze([
  'forge_plan',
  'forge_run',
  'forge_status',
  'forge_approve',
  'forge_cancel',
  'forge_report',
  'forge_evidence',
])

export const AUX_TOOL_NAMES = Object.freeze(['forge_knowledge', 'forge_ui', 'forge_rea'])

/** 对外声明的依赖（都不在 inject 里：缺了也不该拖挂本插件） */
export const OPTIONAL_PRODUCTS = Object.freeze(['dsh-rea-workbench', 'dsh-craft-anything-mode'])

/**
 * Built-in Craft engine tools, exposed in Forge's own namespace so a Forge
 * install does not need the external Craft plugin at runtime.
 */
export const BUILTIN_CRAFT_TOOL_NAMES = Object.freeze([
  'forge_craft_explore', 'forge_craft_checkpoint', 'forge_craft_run',
  'forge_craft_requirements', 'forge_craft_spec', 'forge_craft_plan',
  'forge_craft_edit', 'forge_craft_test', 'forge_craft_review',
  'forge_craft_evidence', 'forge_craft_mode', 'forge_craft_gate', 'forge_craft_task',
])

/** Build fresh definitions (renamed into the forge_craft_* namespace). */
export function builtinCraftToolDefinitions() {
  const definitions = [
    craftExploreToolDefinition(), craftCheckpointToolDefinition(), craftPipelineToolDefinition(),
    ...buildCraftEngineTools(),
  ]
  return definitions.map((definition) => ({
    ...definition,
    name: 'forge_' + definition.name,
    description: `[Forge 内置 Craft 引擎] ${definition.description}`,
  }))
}

const text = (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]

/**
 * 构造工具定义。deps 用于测试注入（不依赖真实宿主）。
 * @param {{ getProducts?: () => object }} [deps]
 */
export function toolDefinition(deps = {}) {
  const getProducts = typeof deps.getProducts === 'function' ? deps.getProducts : () => ({})

  // 进程内状态（明确不持久化）
  const tasks = new Map()
  const adapters = createRegistry()

  return {
    name: TOOL_NAME,
    description:
      '深锻合集入口（V2.0 规格）：Schema 校验、任务状态机、策略判定、Adapter 清单、报告渲染。'
      + 'action=schema 列出契约与枚举；action=evidence 校验一条证据；action=task 创建/迁移/恢复任务；'
      + 'action=policy 做策略判定或签发审批；action=adapter 校验或登记适配器清单；action=report 构建并渲染报告；'
      + 'action=products 报告两个产品包是否可用。'
      + '**只做契约与决策，不执行任何外部工具，也不是沙箱。**',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['schema', 'evidence', 'task', 'policy', 'adapter', 'report', 'products'],
          description: '要执行的动作。',
        },
        input: { type: 'object', additionalProperties: true, description: '该动作的输入对象。' },
        taskId: { type: 'string', description: 'task 动作的任务 id。' },
        to: { type: 'string', description: 'task 动作的目标状态。' },
        runId: { type: 'string', description: '进入 RUNNING 时必填的 run id。' },
        format: { type: 'string', enum: [...SUPPORTED_FORMATS], description: 'report 动作的输出格式。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: text,
    },
    async execute(args) {
      const action = typeof args?.action === 'string' ? args.action : ''

      if (action === 'schema') {
        return {
          ok: true,
          schema_version: SCHEMA_VERSION,
          evidence_statuses: EVIDENCE_STATUSES,
          task_statuses: TASK_STATUSES,
          adapter_capabilities: ADAPTER_CAPABILITIES,
          adapter_lifecycle: ADAPTER_LIFECYCLE,
          report_sections: REPORT_SECTIONS,
          formats: SUPPORTED_FORMATS,
          policy_id: POLICY_ID,
          decisions: DECISIONS,
          risk_levels: RISK_LEVELS,
          note: '枚举即契约；报告不提供总分。',
        }
      }

      if (action === 'evidence') {
        const verdict = evidence(args?.input)
        return verdict.ok ? { ok: true, value: verdict.value } : { ok: false, errors: verdict.errors }
      }

      if (action === 'task') {
        const taskId = typeof args?.taskId === 'string' ? args.taskId : ''
        if (taskId === '') return { ok: false, error: 'taskId 必填' }

        if (!tasks.has(taskId)) {
          const state = createTaskState(taskId)
          const started = transition(state, { to: 'CREATED', at: new Date().toISOString(), actor: 'forge' })
          if (!started.ok) return { ok: false, error: started.error }
          tasks.set(taskId, started.state)
          if (args?.to === undefined) {
            return { ok: true, task_id: taskId, status: started.state.status, note: '已创建；用 to 指定目标状态继续迁移' }
          }
        }

        const current = tasks.get(taskId)
        const moved = transition(current, {
          to: args?.to,
          runId: args?.runId,
          at: new Date().toISOString(),
          actor: 'forge',
        })
        if (!moved.ok) return { ok: false, error: moved.error, current: current.status, allowed: recoverable(current) }
        tasks.set(taskId, moved.state)
        return {
          ok: true,
          task_id: taskId,
          status: moved.state.status,
          history: moved.state.history.length,
          runs: moved.state.runs.length,
          terminal: isTerminal(moved.state),
        }
      }

      if (action === 'policy') {
        const input = args?.input ?? {}
        if (input.kind === 'grant') {
          return {
            ok: false,
            error_code: 'POLICY_HOST_ONLY',
            error: '模型面不允许签发审批；审批只能由受信宿主通过 ForgeService.approve（DSH 用户确认入口 forge_approve）签发。',
          }
        }
        if (input.kind === 'verify') {
          return verifyApproval(input.approval, { action: input.action, scope: input.scope ?? null }, input.now)
        }
        return decide(input)
      }

      if (action === 'adapter') {
        const input = args?.input ?? {}
        if (input.kind === 'register') {
          const result = adapters.register(input.manifest)
          return result.ok ? { ok: true, ...result, registered: adapters.list() } : { ok: false, errors: result.errors }
        }
        if (input.kind === 'advance') {
          return adapters.advance(input.id, input.phase)
        }
        if (input.kind === 'list') {
          return { ok: true, registered: adapters.list(), planned: PLANNED_ADAPTERS }
        }
        import('./src/core/schema.js')
        return validateManifest(input.manifest)
      }

      if (action === 'report') {
        const built = buildReport(args?.input)
        if (!built.ok) return { ok: false, errors: built.errors }
        const refs = checkEvidenceRefs(built.report, Array.isArray(args?.input?.evidence) ? args.input.evidence.map((item) => item.id) : null)
        const rendered = renderReport(built.report, typeof args?.format === 'string' ? args.format : 'markdown')
        return { ok: true, evidence_check: refs, format: args?.format ?? 'markdown', rendered }
      }

      if (action === 'products') {
        const products = getProducts()
        const found = {}
        for (const id of OPTIONAL_PRODUCTS) {
          found[id] = products !== null && typeof products === 'object' && products[id] !== undefined
        }
        return {
          ok: true,
          products: found,
          note: '两个产品包由各自仓库提供（GitHub: FGCGDroid/rea-workbench、FGCGDroid/dsh-craft-anything-mode）；本插件不复制它们的代码。',
        }
      }

      return { ok: false, error: `未知 action：${JSON.stringify(args?.action)}；可用 schema / evidence / task / policy / adapter / report / products` }
    },
  }
}

/**
 * DSH tool definitions for the orchestration stack. Every tool delegates to the
 * same ForgeService instance owned by the plugin load; none creates its own
 * Runtime or Store.
 */
export function orchestrationToolDefinitions(service) {
  if (!service ||
      typeof service.plan !== 'function' || typeof service.run !== 'function' ||
      typeof service.status !== 'function' || typeof service.cancel !== 'function' ||
      typeof service.approve !== 'function' || typeof service.report !== 'function') {
    throw new TypeError('A ForgeService instance is required')
  }
  const output = () => ({ schema: { type: 'object', additionalProperties: true }, render: text })
  const call = async (fn) => {
    try {
      return await fn()
    } catch (error) {
      return { ok: false, error_code: 'FORGE_TOOL_ERROR', error: error instanceof Error ? error.message : String(error) }
    }
  }
  const workflowProperties = {
    workflowId: { type: 'string', minLength: 1, description: 'forge_plan 返回的 workflowId（与 planId 相同）' },
    planId: { type: 'string', minLength: 1, description: 'planId 别名；必须与 workflowId 指向同一工作流' },
  }

  return [
    {
      name: 'forge_plan',
      description:
        '生成并通过统一 PlanValidator 的计划（REA / Craft / Hybrid DAG），持久化计划、任务与工作流元数据到 Forge DurableStore，返回 workflowId / planId / planHash。'
        + '只创建计划，不执行任务，不调用外部适配器。可用 replanOf 基于旧工作流创建新的 revision，旧计划与失败记录保持不可变。',
      parameters: {
        type: 'object',
        properties: {
          goal: { type: 'string', minLength: 1, description: '要完成的目标' },
          mode: { type: 'string', enum: ['rea', 'craft', 'hybrid'], description: '计划模式' },
          constraints: { type: 'array', items: { type: 'string', minLength: 1 }, description: '约束条件列表' },
          acceptance: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, description: '验收标准列表' },
          maxTasks: { type: 'integer', minimum: 1, maximum: 100, description: '任务预算上限（默认 20）' },
          projectId: { type: 'string', minLength: 1, description: '可选：已有项目 id' },
          projectName: { type: 'string', minLength: 1, description: '可选：新项目名称（与 projectId 互斥）' },
          replanOf: { type: 'string', minLength: 1, description: '可选：旧 workflowId；在其项目内创建修订计划并保留旧计划' },
          replanReason: { type: 'string', minLength: 1, description: '可选：重规划原因（需与 replanOf 搭配）' },
          requiredEvidence: {
            type: 'array',
            description: '可选：Craft/交付阶段前必须满足的证据需求',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string', minLength: 1 },
                scope: { type: 'array', items: { type: 'string', minLength: 1 } },
                minTrust: { type: 'string', enum: ['observed', 'validated'] },
              },
              required: ['kind'],
              additionalProperties: false,
            },
          },
          specRef: {
            type: 'object',
            description: '可选：规格引用（sha256/revision/uri）；与计划绑定并写入报告',
            properties: {
              sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
              revision: { type: 'integer', minimum: 1 },
              uri: { type: 'string', minLength: 1 },
            },
            additionalProperties: false,
          },
          craft: {
            type: 'object',
            additionalProperties: true,
            description: '可选：Craft 自动构建准备上下文 {mode, rules, requirements, plan, specText}。准备与显式构建合同绑定；深层授权只能由宿主 craftAuthorizer 提供，不能通过本字段传入。',
          },
        },
        required: ['goal', 'mode', 'acceptance'],
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.plan(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    {
      name: 'forge_run',
      description:
        '启动该工作流的统一 Runtime：只领取属于该计划的 READY 任务。默认由 DSH 托管子智能体在当前会话内执行'
        + '（沿用当前 DSH 预设、工具与模型）；若宿主按 role 注册了外部 Adapter，则优先使用该 Adapter。'
        + '立即返回 workflowId / planId / running；不阻塞等待长任务完成。每次任务执行仍需匹配审批。',
      parameters: {
        type: 'object',
        properties: { ...workflowProperties },
        additionalProperties: false,
      },
      output: output(),
      async execute(args, exec) {
        return call(() => service.run(args ?? {}, {
          parentAgent: exec?.agent, correlationId: randomUUID(),
        }))
      },
    },
    {
      name: 'forge_status',
      description: '按 workflowId / planId 查询同一工作流的最新持久化状态、任务计数和任务状态。',
      parameters: {
        type: 'object',
        properties: { ...workflowProperties },
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.status(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    {
      name: 'forge_approve',
      description:
        '为指定工作流（可选指定 taskId）的本次任务执行签发限时审批，绑定 project、taskId、adapterName、attempt 与 TTL；'
        + 'DSH 原生执行对应 adapterName=dsh-native。不返回审批令牌本身。DSH 宿主会在工具入口向用户请求确认。',
      parameters: {
        type: 'object',
        properties: {
          ...workflowProperties,
          taskId: { type: 'string', minLength: 1, description: '可选：只审批指定任务；省略则审批该工作流所有未完成任务' },
          ttlMs: { type: 'integer', minimum: 1, maximum: 86400000, description: '审批有效期（毫秒），默认 5 分钟' },
        },
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.approve(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    {
      name: 'forge_cancel',
      description:
        '请求取消该工作流的活动 Runtime 执行（触发 AbortSignal）。立即返回 cancel_requested 与 terminated:false；'
        + '实际任务是否停止必须通过 forge_status 读取，不伪称已终止。',
      parameters: {
        type: 'object',
        properties: { ...workflowProperties },
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.cancel(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    {
      name: 'forge_report',
      description: '生成工作流编排报告（任务状态、计数、限制说明）。不替代独立验证、证据台账校验或产物审计。',
      parameters: {
        type: 'object',
        properties: {
          ...workflowProperties,
          format: { type: 'string', enum: ['json', 'markdown'], description: '报告格式，默认 markdown' },
        },
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.report(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    {
      name: 'forge_evidence',
      description:
        '操作项目的证据账本：append 追加证据并登记原始 artifact（可传 artifactHash 或 artifactContent），list/search/retrieve/revisions 只读查询，'
        + 'verify 用独立支持证据复核。证据需显式来源、状态与限制说明；证据不足时工作流会停在 needs_replan，而不是伪造通过。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['append', 'list', 'search', 'retrieve', 'verify', 'revisions', 'import-craft'] },
          workflowId: { type: 'string', minLength: 1 },
          planId: { type: 'string', minLength: 1 },
          projectId: { type: 'string', minLength: 1 },
          evidence: { type: 'object', additionalProperties: true },
          visibility: { type: 'string', enum: ['public-observation', 'user-requirement', 'internal-analysis', 'derived'] },
          artifactHash: { type: 'string', minLength: 1 },
          artifactContent: {},
          mediaType: { type: 'string', minLength: 1 },
          evidenceId: { type: 'string', minLength: 1 },
          supportingId: { type: 'string', minLength: 1 },
          verifier: { type: 'string', minLength: 1 },
          result: { type: 'string', enum: ['confirmed', 'rejected'] },
          query: { type: 'string', minLength: 1 },
          status: { type: 'string', enum: ['OBSERVED', 'DERIVED', 'INFERRED', 'UNKNOWN'] },
          taskId: { type: 'string', minLength: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 5000 },
          includeGraph: { type: 'boolean', description: 'retrieve 是否扩展关系图邻接证据（默认 true）' },
          root: { type: 'string', minLength: 1, description: 'import-craft：Craft 项目根目录（读取 investigation/evidence.jsonl）' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.evidence(args ?? {}, { correlationId: randomUUID() }))
      },
    },
  ]
}

/** Knowledge and Dashboard/UI tool definitions (delegate to the same ForgeService). */
export function auxiliaryToolDefinitions(service) {
  if (!service) throw new TypeError('A ForgeService instance is required')
  const output = () => ({ schema: { type: 'object', additionalProperties: true }, render: text })
  const call = async (fn) => {
    try { return await fn() } catch (error) {
      return { ok: false, error_code: 'FORGE_TOOL_ERROR', error: error instanceof Error ? error.message : String(error) }
    }
  }
  const rea = service.reaEngine ?? new ReaEngine({ providers: new AnalysisProviders() })
  return [
    {
      name: 'forge_knowledge',
      description: '操作项目的知识库：append 追加知识项（支持 supersedes 生成 revision），get/list/revisions/search/retrieve 只读查询。检索按精确/标签/全文/关系图/可选向量分层。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['append', 'get', 'list', 'search', 'retrieve', 'revisions'] },
          workflowId: { type: 'string', minLength: 1 },
          planId: { type: 'string', minLength: 1 },
          projectId: { type: 'string', minLength: 1 },
          knowledge: { type: 'object', additionalProperties: true },
          knowledgeId: { type: 'string', minLength: 1 },
          query: { type: 'string', minLength: 1 },
          kind: { type: 'string', minLength: 1 },
          tag: { type: 'string', minLength: 1 },
          limit: { type: 'integer', minimum: 1, maximum: 5000 },
          includeGraph: { type: 'boolean' },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.knowledge(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    {
      name: 'forge_ui',
      description: '生成单个工作流的离线只读 HTML 仪表盘（任务监控、证据浏览、知识库、失败/风险、架构视图）。无脚本、无外部资源，可直接保存为报告 artifact。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['render'] },
          workflowId: { type: 'string', minLength: 1 },
          planId: { type: 'string', minLength: 1 },
        },
        required: ['action'],
        additionalProperties: false,
      },
      output: output(),
      async execute(args) {
        return call(() => service.dashboard(args ?? {}, { correlationId: randomUUID() }))
      },
    },
    reaToolDefinition(rea, {
      ...(typeof service.reaAuthorizer === 'function' ? { authorize: service.reaAuthorizer } : {}),
    }),
  ]
}

/** 供其它插件读取的静态能力声明 */
export function describe() {
  return {
    name,
    preset: PRESET_ID,
    schema_version: SCHEMA_VERSION,
    optional_products: [...OPTIONAL_PRODUCTS],
    tools: [TOOL_NAME, ...ORCHESTRATION_TOOL_NAMES, ...AUX_TOOL_NAMES],
    builtin_craft_tools: [...BUILTIN_CRAFT_TOOL_NAMES],
    note: '契约工具只做契约与决策；编排工具通过 SQLite 持久化，默认优先使用 DSH 原生子智能体（dsh-native）在当前会话内执行，也可由宿主按 role 注册外部 Adapter；内置 Craft 引擎与 G1–G5 门禁（forge_craft_*）、知识库/离线 UI 与 REA 能力路由（forge_rea）；提供器能力未注册时明确失败，不内置或自动启动外部应用；不是沙箱。',
  }
}

export function apply(ctx, config = {}) {
  const options = config !== null && typeof config === 'object' ? config : {}
  const service = new ForgeService({
    ...(options.dbPath !== undefined ? { dbPath: options.dbPath } : {}),
    ...(options.store !== undefined ? { store: options.store } : {}),
    ...(options.authorize !== undefined ? { authorize: options.authorize } : {}),
    ...(options.selectAdapter !== undefined ? { selectAdapter: options.selectAdapter } : {}),
    ...(options.concurrency !== undefined ? { concurrency: options.concurrency } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.maxExecutions !== undefined ? { maxExecutions: options.maxExecutions } : {}),
    ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
    ...(options.shouldRetry !== undefined ? { shouldRetry: options.shouldRetry } : {}),
    ...(options.independentVerify !== undefined ? { independentVerify: options.independentVerify } : {}),
    ...(options.importRoots !== undefined ? { importRoots: options.importRoots } : {}),
    ...(options.workspaceRoot !== undefined ? { workspaceRoot: options.workspaceRoot } : {}),
    ...(options.workspaceRequireAnchored !== undefined ? { workspaceRequireAnchored: options.workspaceRequireAnchored } : {}),
    ...(options.workspaceLockDbPath !== undefined ? { workspaceLockDbPath: options.workspaceLockDbPath } : {}),
    ...(options.budgetDbPath !== undefined ? { budgetDbPath: options.budgetDbPath } : {}),
    ...(options.budgetLimitMicros !== undefined ? { budgetLimitMicros: options.budgetLimitMicros } : {}),
    ...(options.estimateCostMicros !== undefined ? { estimateCostMicros: options.estimateCostMicros } : {}),
    ...(options.measureCostMicros !== undefined ? { measureCostMicros: options.measureCostMicros } : {}),
    ...(options.budgetUnit !== undefined ? { budgetUnit: options.budgetUnit } : {}),
    ...(options.verifyCostUsage !== undefined ? { verifyCostUsage: options.verifyCostUsage } : {}),
    ...(options.craftAuthorizer !== undefined ? { craftAuthorizer: options.craftAuthorizer } : {}),
    ...(options.artifactDirectory !== undefined ? { artifactDirectory: options.artifactDirectory } : {}),
    ...(options.maxConcurrentTasks !== undefined ? { maxConcurrentTasks: options.maxConcurrentTasks } : {}),
    ...(options.maxProjectTasks !== undefined ? { maxProjectTasks: options.maxProjectTasks } : {}),
    ...(options.adapters !== undefined ? { adapters: options.adapters } : {}),
  })
  let reaEngine = options.reaEngine
  let automaticReaProvider = false
  if (reaEngine !== undefined) {
    if (typeof reaEngine?.capabilities !== 'function' || typeof reaEngine?.analyze !== 'function') {
      throw new Error('reaEngine must expose capabilities() and analyze()')
    }
  } else {
    const providers = new AnalysisProviders()
    if (options.reaProviders !== undefined) {
      if (!Array.isArray(options.reaProviders)) throw new Error('reaProviders must be an array')
      for (const provider of options.reaProviders) providers.register(provider)
    } else if (options.autoReaTools !== false &&
        typeof ctx.tools?.get === 'function' && typeof ctx.tools?.execute === 'function') {
      providers.register(createDshReaWorkbenchProvider({
        tools: ctx.tools,
        agentFor: (context) => context?.agent,
      }))
      automaticReaProvider = true
    }
    reaEngine = new ReaEngine({
      providers,
      ...(options.reaTimeoutMs !== undefined ? { defaultTimeoutMs: options.reaTimeoutMs } : {}),
    })
  }
  if (options.reaAuthorizer !== undefined && typeof options.reaAuthorizer !== 'function') {
    throw new Error('reaAuthorizer must be a function')
  }
  let reaAuthorizer = options.reaAuthorizer
  if (typeof reaAuthorizer !== 'function' && automaticReaProvider) {
    reaAuthorizer = createDefaultDshReaAuthorizer()
  }
  service.reaEngine = reaEngine
  if (typeof reaAuthorizer === 'function') service.reaAuthorizer = reaAuthorizer
  let subagents
  try {
    subagents = typeof ctx.get === 'function' ? ctx.get('subagents') : undefined
  } catch {
    subagents = undefined
  }
  const nativeOptions = options.native !== null && typeof options.native === 'object' ? options.native : {}
  const nativeProvider = String(nativeOptions.providerName ?? options.nativeProvider ?? 'spawn').trim() || 'spawn'
  const nativeAvailable = Boolean(subagents && typeof subagents.startActivation === 'function' &&
    typeof subagents.getProvider === 'function')
  const configuredAdapters = options.adapters instanceof Map
    ? new Set(options.adapters.keys())
    : new Set(Object.keys(options.adapters ?? {}))
  if (options.native === true && !nativeAvailable) {
    throw new Error('DSH native scheduling was requested but ctx.get("subagents") is unavailable')
  }
  if (options.native !== false && nativeAvailable && !configuredAdapters.has('dsh-native')) {
    const rolePresets = nativeOptions.rolePresets ?? options.rolePresets ?? {
      research: 'forge-readonly',
      architect: 'forge-readonly',
      reviewer: 'forge-readonly',
      'evidence-analyst': 'forge-readonly',
    }
    const registered = service.registerAdapter('dsh-native', createDshNativeAdapter({
      subagents,
      providerName: nativeProvider,
      rolePresets,
      ...(nativeOptions.restrictedRoles !== undefined ? { restrictedRoles: nativeOptions.restrictedRoles } : {}),
      ...(nativeOptions.strictRoleIsolation !== undefined ? { strictRoleIsolation: nativeOptions.strictRoleIsolation } : {}),
      ...(nativeOptions.verifyRolePreset !== undefined ? { verifyRolePreset: nativeOptions.verifyRolePreset } : {}),
    }))
    if (!registered.ok) throw new Error(registered.error ?? 'Failed to register dsh-native adapter')
  }
  // Expose the single ForgeService instance itself so hosts can register
  // adapters / read state directly; attach the legacy describe() fields too.
  Object.assign(service, describe())
  ctx.provide('dshForge', service)
  ctx.effect(() => {
    const disposers = []
    const register = (definition) => {
      const dispose = ctx.tools.register(definition)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
    try {
      register(toolDefinition({
        getProducts: () => {
          const products = {}
          for (const id of OPTIONAL_PRODUCTS) {
            try {
              if (ctx.get(id.replace(/^@/, '')) !== undefined) products[id] = true
            } catch {
              // 取不到就算不可用，不抛错
            }
          }
          return products
        },
      }))
      for (const definition of orchestrationToolDefinitions(service)) register(definition)
      for (const definition of auxiliaryToolDefinitions(service)) register(definition)
      if (options.builtinCraftTools !== false) {
        for (const definition of builtinCraftToolDefinitions()) {
          register(withCraftSessionRoot(wrapCraftTool(definition), ctx))
        }
      }
      if (typeof ctx.on === 'function') {
        const dispose = ctx.on('tools/pre-execute', (exec, next) => {
          if (exec?.name === 'forge_approve') {
            return Promise.resolve({
              kind: 'ask',
              reason: 'Forge approval grants time-limited adapter execution permission. Confirm the workflow, task and adapter scope.',
            })
          }
          return next()
        })
        if (typeof dispose === 'function') disposers.push(dispose)
      }
    } catch (error) {
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch { /* best-effort cleanup */ }
      }
      Promise.resolve(service.shutdown()).catch(() => {})
      throw error
    }
    return async () => {
      for (const dispose of disposers.reverse()) {
        try { dispose() } catch { /* best-effort cleanup */ }
      }
      await service.shutdown()
    }
  })
  ctx.logger?.info?.('%s: 就绪（工具 %s 个；编排工作流使用 SQLite + %s；内置 Craft 引擎 %s；两个可选产品包）',
    name, 1 + ORCHESTRATION_TOOL_NAMES.length + AUX_TOOL_NAMES.length +
      (options.builtinCraftTools === false ? 0 : BUILTIN_CRAFT_TOOL_NAMES.length),
    nativeAvailable ? `DSH 原生子智能体（provider=${nativeProvider}）` : '已注册 Adapter',
    options.builtinCraftTools === false ? '关闭' : '已启用')
}

export default { name, inject, apply }
