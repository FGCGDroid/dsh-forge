/**
 * `policy.js`（预设作用域内的工具收敛）与 `tool-policy.js`（唯一真源）的测试。
 *
 * 重点不是"能跑"，而是三条失败路径都不许把预设拖挂：
 *   读不到工具清单 / 没有已注册门禁工具 / restrict 抛错 —— 三者都必须降级放行。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, inject, name } from '../policy.js'
import { CLEANUP_TOOLS, GATED_TOOL_NAMES, WRITE_TOOLS, isGatedTool } from '../tool-policy.js'

/** 最小 Host ctx 替身 */
const makeHost = (definitions, { restrictThrows = false } = {}) => {
  const restricted = []
  const warned = []
  const infoed = []
  const disposers = []
  let lifted = 0

  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    logger: {
      info: (...args) => infoed.push(args),
      warn: (...args) => warned.push(args),
      error() {},
      debug() {},
    },
    tools: {
      definitions() {
        if (definitions instanceof Error) throw definitions
        return definitions
      },
      restrict(filter) {
        if (restrictThrows) throw new Error('restrict unavailable')
        restricted.push(filter)
        return () => { lifted += 1 }
      },
    },
  }

  return { ctx, restricted, warned, infoed, disposers, get lifted() { return lifted } }
}

test('插件元数据：名称与硬依赖', () => {
  assert.equal(name, 'rea-tool-policy')
  assert.deepEqual(inject, ['tools'], '没有 ctx.tools 就无从收敛')
  assert.equal(typeof apply, 'function')
})

test('只收敛"当前真实注册"的门禁工具', () => {
  const registered = [
    { name: 'set_comment' },
    { name: 'install_adb_package' },
    { name: 'read_bytes' },
    { name: 'rea_workbench' },
  ]
  const host = makeHost(registered)
  apply(host.ctx)

  assert.equal(host.restricted.length, 1)
  const { deny } = host.restricted[0]
  assert.deepEqual([...deny].sort(), ['install_adb_package', 'set_comment'])
  assert.equal(deny.includes('read_bytes'), false, '只读工具不该被收敛')
  assert.equal(deny.includes('rea_workbench'), false, '多路复用器本身必须保留')
})

test('deny 里不得出现未注册的名字（restrict 遇 unknown 会抛错）', () => {
  const registered = [{ name: 'set_comment' }]
  const host = makeHost(registered)
  apply(host.ctx)

  const { deny } = host.restricted[0]
  for (const toolName of deny) {
    assert.ok(registered.some((d) => d.name === toolName), `${toolName} 并未注册，会导致挂载失败`)
  }
})

test('没有任何已注册门禁工具时：不调用 restrict，也不抛错', () => {
  const host = makeHost([{ name: 'read_bytes' }, { name: 'list_procedures' }])
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0, '无匹配时不应下发空 deny')
  assert.equal(host.warned.length, 0, '这不是异常路径，不该 warn')
})

test('definitions 读不到时：降级放行，不阻断预设', () => {
  const host = makeHost(new Error('registry unavailable'))
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0)
  assert.ok(host.warned.length >= 1, '应留下 warn 以便排查')
})

test('restrict 抛错时：降级放行，不阻断预设', () => {
  const host = makeHost([{ name: 'set_comment' }], { restrictThrows: true })
  assert.doesNotThrow(() => apply(host.ctx))
  assert.equal(host.restricted.length, 0, '抛错时不应记录成功')
  assert.ok(host.warned.length >= 1, '应留下 warn 以便排查')
})

test('收敛返回的 disposer 真的能撤销', () => {
  const host = makeHost([{ name: 'set_comment' }])
  apply(host.ctx)

  assert.equal(host.disposers.length, 1)
  assert.equal(host.lifted, 0)
  host.disposers[0]()
  assert.equal(host.lifted, 1, '撤销后应调用 restrict 返回的 disposer')
})

// ── tool-policy.js（唯一真源）──────────────────────────────

test('唯一真源：门禁集合与判据自洽', () => {
  assert.ok(GATED_TOOL_NAMES.length > 20, `门禁列表太小：${GATED_TOOL_NAMES.length}`)
  assert.equal(new Set(GATED_TOOL_NAMES).size, GATED_TOOL_NAMES.length, '不应有重复')
  assert.deepEqual([...GATED_TOOL_NAMES].sort(), [...GATED_TOOL_NAMES], '应保持排序，便于 diff')

  // 写/系统类命中
  assert.equal(isGatedTool('set_comment'), true)
  assert.equal(isGatedTool('install_adb_package'), true)
  assert.equal(isGatedTool('gdb_console'), true)

  // 清理类即使命中前缀正则也必须放行（否则出错后无法收尾）
  for (const cleanup of CLEANUP_TOOLS) {
    assert.equal(isGatedTool(cleanup), false, `${cleanup} 属清理工具，必须始终可用`)
  }

  // 常规只读工具不命中
  for (const readOnly of ['read_bytes', 'list_procedures', 'analyze_function', 'search_strings', 'rea_workbench']) {
    assert.equal(isGatedTool(readOnly), false, `${readOnly} 不该被门禁`)
  }
})

test('唯一真源：非字符串与空名安全返回 false', () => {
  assert.equal(isGatedTool(undefined), false)
  assert.equal(isGatedTool(''), false)
  assert.equal(isGatedTool(42), false)
})

test('唯一真源：WRITE_TOOLS 全部进入 GATED_TOOL_NAMES', () => {
  for (const toolName of WRITE_TOOLS) {
    assert.ok(GATED_TOOL_NAMES.includes(toolName), `${toolName} 漏了`)
  }
})
