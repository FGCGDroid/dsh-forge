/**
 * CLI（规格 §8.1 的命令草案）。
 *
 * 只实现本插件**真的能做**的部分：
 *   forge doctor      —— 环境与依赖检查（§13.2 安装体验目标）
 *   forge schema      —— 打印全部枚举与 Schema 版本
 *   forge policy check <action> [--scope S] —— 按策略判定一个动作
 *   forge adapter list —— 列出声明的适配器与状态
 *
 * 明确不实现（会如实报"由产品包提供"或"未实现"，并返回非零退出码）：
 *   rea analyze / craft build / craft verify 等 —— 属于两个产品仓库的 CLI，
 *   本插件不复制、不冒充（规格 §8.1 末段：不得把未实现写成已支持）。
 */

import { realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ADAPTER_CAPABILITIES, ADAPTER_LIFECYCLE, EVIDENCE_STATUSES, REPORT_SECTIONS, SCHEMA_VERSION, TASK_STATUSES } from '../core/schema.js'
import { DECLARED_ADAPTERS, auditDeclared } from '../adapters/index.js'
import { DECISIONS, REGISTRY, decide } from '../security/policy.js'
import { SUPPORTED_FORMATS } from '../reports/report.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

const out = (line = '') => process.stdout.write(`${line}\n`)
const err = (line) => process.stderr.write(`${line}\n`)

/** 环境与依赖检查（§13.2：不自动下载、不执行未知二进制） */
function doctor() {
  const checks = []

  const nodeMajor = Number(process.versions.node.split('.')[0])
  checks.push({
    name: 'node',
    ok: nodeMajor >= 22,
    detail: `${process.versions.node}（要求 >=22：测试用 --test-isolation=none，22.8+ 才支持）`,
    fix: nodeMajor >= 22 ? null : '升级 Node 到 22.8 或更高',
  })

  checks.push({
    name: 'platform',
    ok: true,
    detail: `${process.platform}/${process.arch}`,
    fix: null,
    note: '支持的平台矩阵见 docs/RELEASE_CHECKLIST.md，未验证平台不标"已支持"',
  })

  const declared = auditDeclared()
  checks.push({
    name: 'adapters',
    ok: declared.ok,
    detail: `${DECLARED_ADAPTERS.length} 个声明，全部 not-implemented`,
    fix: declared.ok ? null : declared.problems.join('；'),
    note: '声明 ≠ 可用；调用会返回 DEPENDENCY 或"未实现"',
  })

  checks.push({
    name: 'products',
    ok: true,
    detail: 'dsh-rea-workbench / dsh-craft-anything-mode 由各自仓库提供',
    fix: null,
    note: '本插件不检测它们的安装状态可视为"未安装"；缺了预设仍可挂载',
  })

  let failed = 0
  for (const check of checks) {
    if (check.ok) out(`  ✓ ${check.name.padEnd(12)} ${check.detail}`)
    else {
      failed += 1
      err(`  ✗ ${check.name.padEnd(12)} ${check.detail}`)
      if (check.fix) err(`      处理：${check.fix}`)
    }
    if (check.note) out(`      ${check.note}`)
  }

  out('')
  out(failed === 0 ? '✓ 环境检查通过（适配器均为声明状态，符合规格）' : `✖ ${failed} 项需要处理`)
  return failed === 0 ? 0 : 1
}

function schema() {
  out(`schema_version: ${SCHEMA_VERSION}`)
  out(`evidence_statuses: ${EVIDENCE_STATUSES.join(', ')}`)
  out(`task_statuses: ${TASK_STATUSES.join(', ')}`)
  out(`adapter_capabilities: ${ADAPTER_CAPABILITIES.join(', ')}`)
  out(`adapter_lifecycle: ${ADAPTER_LIFECYCLE.join(' → ')}`)
  out(`report_formats: ${SUPPORTED_FORMATS.join(', ')}（HTML/SARIF 未实现）`)
  out(`policy_decisions: ${DECISIONS.join(', ')}`)
  out(`report_sections: ${REPORT_SECTIONS.length} 项`)
  out(`policy_registry: ${Object.keys(REGISTRY).length} 个已登记动作`)
  out('')
  out(`JSON Schema 文件：${join(ROOT, 'schemas')}`)
  return 0
}

function policyCheck(args) {
  const action = args[1]
  if (action === undefined) {
    err('用法：forge policy check <action> [--scope S]')
    return 2
  }
  const scopeIndex = args.indexOf('--scope')
  const scope = scopeIndex === -1 ? null : args[scopeIndex + 1] ?? null
  const verdict = decide({ action, scope })
  out(JSON.stringify(verdict, null, 2))
  return verdict.decision === 'DENY' ? 1 : 0
}

function adapterList() {
  out('已声明的适配器（全部未实现，§7.3 顺序）：')
  for (const adapter of [...DECLARED_ADAPTERS].sort((a, b) => a.order - b.order)) {
    out(`  ${adapter.order}. ${adapter.id.padEnd(12)} ${adapter.status.padEnd(16)} 能力：${adapter.capabilities.join(', ')}`)
  }
  const audit = auditDeclared()
  out('')
  out(audit.ok ? '✓ 清单一致：没有任何适配器被标成已实现' : `✖ 清单异常：${audit.problems.join('；')}`)
  return audit.ok ? 0 : 1
}

function notImplemented(name, owner) {
  err(`未实现：${name}`)
  err(`  归属：${owner}`)
  err('  规格 §8.1：不得把未实现写成已支持，所以这里直接失败而不是假装执行。')
  return 2
}

export function main(argv = process.argv.slice(2)) {
  const [command, sub] = argv

  if (command === undefined || command === '--help' || command === '-h') {
    out('forge <命令>')
    out('')
    out('  doctor                     环境与依赖检查')
    out('  schema                     打印枚举与 Schema 路径')
    out('  policy check <action>      按策略判定（未登记动作一律 DENY）')
    out('  adapter list               列出声明的适配器')
    out('')
    out('以下属两个产品仓库的 CLI，本插件不实现：')
    out('  rea analyze / rea report export      → dsh-rea-workbench')
    out('  craft build / craft verify / craft study → dsh-craft-anything-mode')
    return 0
  }

  if (command === 'doctor') return doctor()
  if (command === 'schema') return schema()
  if (command === 'policy' && sub === 'check') return policyCheck(argv.slice(1))
  if (command === 'adapter' && sub === 'list') return adapterList()

  if (command === 'rea') return notImplemented(argv.join(' '), 'dsh-rea-workbench（https://github.com/FGCGDroid/rea-workbench）')
  if (command === 'craft') return notImplemented(argv.join(' '), 'dsh-craft-anything-mode（https://github.com/FGCGDroid/dsh-craft-anything-mode）')

  err(`未知命令：${argv.join(' ')}`)
  err('运行 forge --help 查看可用命令。')
  return 2
}

/** 路径规范化成真实路径；失败则回退 resolve */
const realOrSelf = (path) => {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

/**
 * 是否被**直接执行**（而不是被 import）。
 *
 * 必须比 realpath：DSH 用 junction/symlink 把包链进 profile，
 * 此时 `process.argv[1]` 是链接路径、`import.meta.url` 已是真实路径，
 * 直接 resolve 比较会不相等 → CLI 静默什么都不做（1.0.2 的真实缺陷）。
 */
export function isDirectInvocation(argv1 = process.argv[1], moduleUrl = import.meta.url) {
  if (typeof argv1 !== 'string' || argv1 === '') return false
  return realOrSelf(argv1) === realOrSelf(fileURLToPath(moduleUrl))
}

if (isDirectInvocation()) {
  process.exitCode = main()
}
