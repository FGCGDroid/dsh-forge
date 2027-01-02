/**
 * 主预设门禁（guard）测试。
 *
 * 这是 P-01 的闭环验证：必须同时证明
 *   1. 模型直呼写/系统类工具会被拒（安全目标）
 *   2. 工具内部的嵌套调用不被误伤（可用性目标 —— rea_workbench 的合法写通路）
 *
 * 判定依据来自 `ToolExecution` 契约的 `name` 与 `parent` 字段。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { DENIAL_CODE, apply, decide, inject, name } from '../guard.js'
import { GATED_TOOL_NAMES } from '../tool-policy.js'

const makeHost = (options = {}) => {
  const guards = []
  const disposers = []
  const logs = []
  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    logger: {
      info: (...args) => logs.push(['info', ...args]),
      warn: (...args) => logs.push(['warn', ...args]),
      error() {},
    },
    tools: options.noTools
      ? undefined
      : {
        guard(guard) {
          if (options.guardThrows) throw new Error('guard unavailable')
          guards.push(guard)
          return () => {
            const index = guards.indexOf(guard)
            if (index !== -1) guards.splice(index, 1)
          }
        },
      },
  }
  return { ctx, guards, disposers, logs }
}

// ── 纯判定 ────────────────────────────────────────────────

test('元数据：名称与 tools 硬依赖', () => {
  assert.equal(name, 'rea-tool-guard')
  assert.deepEqual(inject, ['tools'])
  assert.equal(DENIAL_CODE, 'REA_TOOL_GATED')
})

test('decide：顶层直呼门禁工具 → 拒绝，且给出可操作指引', () => {
  const gated = GATED_TOOL_NAMES[0]
  const denial = decide({ name: gated })

  assert.ok(denial, `${gated} 应被拒绝`)
  assert.equal(denial.info.code, DENIAL_CODE)
  assert.equal(denial.info.name, gated)
  assert.match(denial.reason, /rea_workbench/, '必须告诉模型正确的调用方式')
  assert.match(denial.reason, /confirm/)
  assert.match(denial.reason, /创造模式/)
})

test('decide：嵌套调用（parent 存在）→ 放行', () => {
  const gated = GATED_TOOL_NAMES[0]
  // parent 是 ToolExecutionToken；只要不是 undefined，就表示"某个工具内部发起的"
  assert.equal(decide({ name: gated, parent: Symbol('token') }), undefined)
  assert.equal(decide({ name: gated, parent: {} }), undefined)
})

test('decide：非门禁工具一律放行', () => {
  for (const toolName of ['string_list', 'list_procedures', 'decompile_function', 'rea_workbench']) {
    assert.equal(decide({ name: toolName }), undefined, `${toolName} 不该被拦`)
  }
})

test('decide：缺失/非法的 name 不拦（不制造误伤）', () => {
  assert.equal(decide({}), undefined)
  assert.equal(decide({ name: '' }), undefined)
  assert.equal(decide({ name: 42 }), undefined)
  assert.equal(decide(undefined), undefined)
  assert.equal(decide(null), undefined)
})

test('decide：所有门禁工具都被覆盖', () => {
  for (const gated of GATED_TOOL_NAMES) {
    assert.ok(decide({ name: gated }), `${gated} 必须被拦`)
  }
})

// ── 插件挂载 ──────────────────────────────────────────────

test('apply：注册一个 guard，并可通过 disposer 撤销', () => {
  const host = makeHost()
  apply(host.ctx)

  assert.equal(host.guards.length, 1)
  assert.equal(host.disposers.length, 1)

  host.disposers[0]()
  assert.equal(host.guards.length, 0, 'disposer 应能撤销门禁')
})

test('apply 注册的 guard：经它判定与 decide 一致', () => {
  const host = makeHost()
  apply(host.ctx)
  const guard = host.guards[0]

  const gated = GATED_TOOL_NAMES[0]
  assert.ok(guard({ name: gated }), '顶层应被拒')
  assert.equal(guard({ name: gated, parent: Symbol('t') }), undefined, '嵌套应放行')
  assert.equal(guard({ name: 'list_procedures' }), undefined)
})

test('apply：guard 挂载失败时降级放行，绝不抛（不阻断预设）', () => {
  const host = makeHost({ guardThrows: true })
  assert.doesNotThrow(() => apply(host.ctx))
  const warned = host.logs.filter(([level]) => level === 'warn')
  assert.equal(warned.length, 1)
  assert.match(String(warned[0][1]), /降级为放行/)
})

test('apply：ctx.tools 缺失时降级放行，绝不抛', () => {
  const host = makeHost({ noTools: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.guards.length, 0)
  assert.equal(host.logs.filter(([level]) => level === 'warn').length, 1)
})

test('apply：成功时打一条含数量的 info 日志', () => {
  const host = makeHost()
  apply(host.ctx)
  const info = host.logs.filter(([level]) => level === 'info')
  assert.equal(info.length, 1)
  assert.equal(info[0].includes(GATED_TOOL_NAMES.length), true, '日志应带上门禁工具数量')
})
