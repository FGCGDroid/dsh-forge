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
 *   · 不执行任何外部适配器（Ghidra/JADX/Frida/Playwright 均未实现，也未声称实现）
 *   · 不是沙箱：策略是决策层，真正的隔离必须由宿主/OS/容器提供
 *   · 不做持久化：本插件只维护进程内状态；工程数据由两个产品包各自落盘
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
import { createTaskState, isTerminal, recoverable, recordRun, transition } from './src/core/task.js'
import { DECISIONS, POLICY_ID, REGISTRY, decide, grantApproval, verifyApproval } from './src/security/policy.js'
import { PLANNED_ADAPTERS, createRegistry, validateManifest } from './src/adapters/registry.js'
import { buildReport, checkEvidenceRefs, renderMarkdown, renderReport, SUPPORTED_FORMATS } from './src/reports/report.js'

export const name = 'dsh-forge'

/** 需要 tools 服务才能注册工具 */
export const inject = ['tools']

export const TOOL_NAME = 'forge'

export const PRESET_ID = 'forge'

/** 对外声明的依赖（都不在 inject 里：缺了也不该拖挂本插件） */
export const OPTIONAL_PRODUCTS = Object.freeze(['dsh-rea-workbench', 'dsh-craft-anything-mode'])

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
          return grantApproval({ action: input.action, scope: input.scope ?? null, actor: input.actor ?? null })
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

/** 供其它插件读取的静态能力声明 */
export function describe() {
  return {
    name,
    preset: PRESET_ID,
    schema_version: SCHEMA_VERSION,
    optional_products: [...OPTIONAL_PRODUCTS],
    note: '只做契约与决策；不执行外部适配器；不是沙箱；进程内状态不持久化。',
  }
}

export function apply(ctx) {
  ctx.provide('dshForge', Object.freeze(describe()))
  ctx.effect(() => ctx.tools.register(toolDefinition({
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
  })))
  ctx.logger?.info?.('%s: 就绪（工具 %s；两个产品包可选）', name, TOOL_NAME)
}

export default { name, inject, apply }
