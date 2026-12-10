/**
 * 预检：把 cordis.patch.yml 里的三个 !!js 表达式在
 * "两个产品都没装" 和 "都装了" 两种情形下各求值一次。
 *
 * 目的：预设里任何一行 !!js 抛错，整个预设就挂载失败（模式从列表消失）。
 * 所以在重启 DSH 之前先证明它们不抛错。
 */

import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const text = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8')

// 三种行：两行是完整表达式，一行是 dshHomePath 简写
const expressions = [...text.matchAll(/^\s*-\s*!!js\s+(.+)$/gm)].map((match) => match[1].trim())
if (expressions.length !== 3) {
  throw new Error(`期望 3 个 !!js 表达式，实际 ${expressions.length}`)
}

const run = (expr, ctx) => {
  const fn = new Function(
    'dshHomePath', 'baseUrl', 'process', 'require', 'module',
    `return (${expr})`,
  )
  return fn(ctx.dshHomePath, ctx.baseUrl, ctx.process ?? process, ctx.require, undefined)
}

/** 模拟 Node < 22.3：没有 process.getBuiltinModule，也没有 require */
const oldNodeProcess = new Proxy({}, {
  get(target, key) {
    if (key === 'getBuiltinModule') return undefined
    if (key === 'versions') return process.versions
    if (key === 'platform') return process.platform
    return undefined
  },
})

const scenarios = [
  {
    name: '两个产品都不在 node_modules 里（回退）',
    baseUrl: 'file:///C:/nonexistent/dsh-forge/index.js',
  },
  {
    name: '两个产品都装了（走 createRequire 解析）',
    baseUrl: 'file:///C:/Users/86186/.dsh/profiles/desktop/node_modules/dsh-forge/index.js',
  },
  {
    name: '老 Node（无 getBuiltinModule、无 require）→ 必须回退而不抛错',
    baseUrl: 'file:///C:/nonexistent/dsh-forge/index.js',
    process: oldNodeProcess,
    require: undefined,
  },
]

let failures = 0
for (const scenario of scenarios) {
  console.log(`\n=== ${scenario.name} ===`)
  const ctx = {
    baseUrl: scenario.baseUrl,
    dshHomePath: (sub) => join('C:/stub/dsh-home', sub),
  }
  for (const [index, expr] of expressions.entries()) {
    try {
      const value = run(expr, ctx)
      const kind = typeof value === 'string' && value.includes('dsh-home') ? '回退到 dshHomePath' : '解析到包内 skills'
      console.log(`  表达式 ${index + 1}: ${kind}`)
      console.log(`    → ${String(value).slice(0, 110)}`)
    } catch (error) {
      failures += 1
      console.error(`  表达式 ${index + 1}: ✖ 抛错 ${error.message}`)
    }
  }
}

console.log('')
if (failures === 0) {
  console.log(`✓ 三个表达式在 ${scenarios.length} 种情形下都不抛错（预设不会因它们挂载失败）`)
} else {
  console.error(`✖ ${failures} 个表达式会抛错——必须先修，否则预设开不出来`)
  process.exitCode = 1
}
