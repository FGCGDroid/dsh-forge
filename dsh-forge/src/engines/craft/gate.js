/**
 * Craft project gates G1–G5.
 *
 * The upstream project used an optional core dependency for these gates. Forge
 * embeds the Craft engine and must be able to evaluate the gates on its own, so
 * this module derives every gate from facts on disk only. Missing or malformed
 * inputs never count as a pass.
 */

import { readFile, readdir } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'

import { craftState, TARGET_DIRS } from './scope.js'
import { validateSpec } from './spec.js'
import { validateEvidence } from './evidence.js'

export const SOURCE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.map', '.bundle',
  '.smali', '.class', '.jar', '.dex', '.apk', '.aar',
  '.java', '.kt', '.swift', '.cs', '.go', '.rs', '.py',
])

const MODES = new Set(['clean-room', 'deep'])
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonEmpty = (value) => typeof value === 'string' && value.trim() !== ''

/** Classify a capture file. Source-like material is a clean-room boundary risk. */
export function classifyCapture(name) {
  const file = typeof name === 'string' ? name : ''
  const ext = extname(file).toLowerCase()
  if (ext === '.map') return 'map'
  if (file.includes('.bundle.')) return 'bundle'
  if (SOURCE_EXTENSIONS.has(ext)) {
    return ['.smali', '.class', '.jar', '.dex', '.apk', '.aar'].includes(ext) ? 'decompiled' : 'source'
  }
  return 'observation'
}

const contains = (parent, child) => {
  const rel = relative(parent, child)
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + '/') && !rel.startsWith('..\\'))
}

async function readText(path) {
  try { return await readFile(path, 'utf8') } catch { return null }
}

async function listFiles(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile()).map((entry) => entry.name)
  } catch { return null }
}

function matchedOf(item) {
  if (!isObject(item)) return undefined
  if (typeof item.matched === 'boolean') return item.matched
  if (typeof item.pass === 'boolean') return item.pass
  if (typeof item.verdict !== 'string') return undefined
  const verdict = item.verdict.trim().toLowerCase()
  if (verdict === 'equivalent' || verdict === 'ok' || verdict.startsWith('pass')) return true
  if (['fail', 'failed', 'mismatch', 'mismatched', 'mismatches', 'not_matched',
    'partial', 'placeholder', 'unknown', 'skipped', 'todo', 'blocked'].includes(verdict)) return false
  return undefined
}

function parseChecks(file, text) {
  let data
  try { data = JSON.parse(text) } catch (error) {
    return { error: `${file} JSON 解析失败：${error instanceof Error ? error.message : String(error)}` }
  }
  const items = Array.isArray(data?.items) ? data.items
    : Array.isArray(data?.checks) ? data.checks
      : Array.isArray(data) ? data : null
  if (items === null) return { error: `${file} 找不到 items / checks 数组` }
  return {
    round: Number.isInteger(data?.round) ? data.round : Number((file.match(/round-(\d+)/) ?? [])[1]),
    items: items.map((item) => ({
      name: item?.name ?? item?.check ?? item?.item ?? item?.id ?? 'unnamed',
      matched: matchedOf(item),
      verdict: typeof item?.verdict === 'string' ? item.verdict : null,
    })),
  }
}

function gate(id, title, status, details = [], remedy = '') {
  return { id, title, status, details, ...(remedy ? { remedy } : {}) }
}

/**
 * Evaluate G1–G5 from the project directory. Pure read: no files are written.
 * @param {string} root craft project root
 */
export async function evaluateCraftGates(root) {
  const projectRoot = resolve(root)
  const state = await craftState(projectRoot)
  const record = state.state === 'ok' && isObject(state.record) ? state.record : null
  const mode = MODES.has(record?.mode) ? record.mode : null
  const gates = []

  // G1 Mode: the mode is explicit and, for deep authorized mode, recorded with
  // an authorization reason. A missing/malformed craft.json is not decidable.
  if (state.state !== 'ok' || record === null) {
    gates.push(gate('G1', 'Mode', 'not_decidable', [
      state.state === 'malformed' ? `craft.json 无法解析：${state.error}` : 'craft.json 不存在',
    ], '用 craft_task action=project-init 建立工程，并用 craft_mode action=lock 锁定模式'))
  } else if (mode === null) {
    gates.push(gate('G1', 'Mode', 'fail', ['模式未锁定：craft.json.mode 必须是 clean-room 或 deep'],
      '先调用 craft_mode action=lock；deep 还需 authorize:true 与 reason'))
  } else if (mode === 'deep' && !nonEmpty(record.mode_audit?.reason)) {
    gates.push(gate('G1', 'Mode', 'fail', ['深度模式缺少审计授权理由 mode_audit.reason'],
      '用 craft_mode action=lock mode=deep authorize:true reason="授权依据" relock:true 重新登记'))
  } else {
    gates.push(gate('G1', 'Mode', 'pass', [`mode=${mode}`]))
  }

  const specText = await readText(join(projectRoot, 'spec.md'))
  const specReport = typeof specText === 'string' && specText.trim() !== ''
    ? validateSpec(specText, { evidenceIds: undefined }) : null

  // G3 reads evidence first so G2 can validate references against real records.
  const evidenceText = await readText(join(projectRoot, 'investigation', 'evidence.jsonl'))
  const evidenceRecords = []
  const malformedEvidence = []
  if (evidenceText !== null) {
    for (const [index, raw] of evidenceText.split(/\r?\n/).entries()) {
      const line = raw.trim()
      if (line === '') continue
      let parsed
      try { parsed = JSON.parse(line) } catch {
        malformedEvidence.push({ line: index + 1, reason: '不是合法 JSON' })
        continue
      }
      const checked = validateEvidence(parsed)
      if (!checked.ok) {
        malformedEvidence.push({ line: index + 1, reason: checked.errors.join('; ') })
        continue
      }
      evidenceRecords.push(checked.record)
    }
  }
  const evidenceById = new Map(evidenceRecords.map((item) => [item.id, item]))
  const evidenceIds = [...evidenceById.keys()]

  // G2 Spec: the ten sections must exist and be filled, and references must be
  // traceable to records in the evidence ledger.
  if (specText === null || specText.trim() === '') {
    gates.push(gate('G2', 'Spec', 'not_decidable', ['spec.md 不存在或为空'],
      '用 craft_spec action=template 生成十节骨架并补完，再用 craft_spec action=validate'))
  } else {
    const report = validateSpec(specText, { evidenceIds })
    if (report.ok) gates.push(gate('G2', 'Spec', 'pass', [`${report.present}/${report.required} 节已填写，引用证据 ${report.evidence_refs.length} 条`]))
    else gates.push(gate('G2', 'Spec', 'fail', report.errors,
      '补齐缺失/空小节，并确保每个证据引用都指向真实证据'))
  }

  // G3 Evidence: valid observed/derived evidence must exist and support spec refs.
  const referenced = specReport?.evidence_refs ?? []
  const missingRefs = referenced.filter((id) => !evidenceById.has(id))
  const referencedRecords = referenced.map((id) => evidenceById.get(id)).filter(Boolean)
  const hasStrongEvidence = referencedRecords.some((item) => ['OBSERVED', 'DERIVED'].includes(item.status))
  if (evidenceText === null) {
    gates.push(gate('G3', 'Evidence', 'not_decidable', ['investigation/evidence.jsonl 不存在'],
      '先用 craft_explore 并写入带来源/时间/环境/限制的证据记录'))
  } else if (malformedEvidence.length > 0) {
    gates.push(gate('G3', 'Evidence', 'fail',
      malformedEvidence.slice(0, 5).map((item) => `第 ${item.line} 行：${item.reason}`),
      '修复或移除损坏的证据行；坏行不能当作通过'))
  } else if (evidenceRecords.length === 0) {
    gates.push(gate('G3', 'Evidence', 'fail', ['证据文件没有任何有效记录'],
      '补充有来源、时间、环境与限制说明的证据'))
  } else if (referenced.length === 0) {
    gates.push(gate('G3', 'Evidence', 'fail', ['规格没有引用任何证据（ev-…）'],
      '在规格中为结论标注证据 id'))
  } else if (missingRefs.length > 0) {
    gates.push(gate('G3', 'Evidence', 'fail', [`规格引用了不存在的证据：${missingRefs.join(', ')}`],
      '补充缺失证据或修正规格引用'))
  } else if (!hasStrongEvidence) {
    gates.push(gate('G3', 'Evidence', 'fail',
      ['规格引用的证据中没有 OBSERVED 或 DERIVED 记录（只有推断/未知不足以建立规格）'],
      '补充直接观测或确定性推导的证据，再重新检查'))
  } else {
    gates.push(gate('G3', 'Evidence', 'pass',
      [`有效证据 ${evidenceRecords.length} 条，规格引用 ${referenced.length} 条且可追踪`]))
  }

  // G4 Boundary: clean-room cannot contain source-like captures; build output
  // cannot overlap read-only target material directories; deep needs a reason.
  const boundaryErrors = []
  const captureNames = (await listFiles(join(projectRoot, 'capture'))) ?? []
  if (mode === 'clean-room') {
    const sourceLike = captureNames.filter((name) => ['source', 'bundle', 'map', 'decompiled'].includes(classifyCapture(name)))
    if (sourceLike.length > 0) {
      boundaryErrors.push(`净室 capture/ 发现源码类素材：${sourceLike.slice(0, 5).join(', ')}`)
    }
  }
  const buildDir = typeof record?.buildDir === 'string' && record.buildDir.trim() !== ''
    ? record.buildDir.trim() : 'app'
  const buildResolved = resolve(projectRoot, buildDir)
  for (const dir of TARGET_DIRS) {
    const targetResolved = resolve(projectRoot, dir)
    if (contains(buildResolved, targetResolved) || contains(targetResolved, buildResolved)) {
      boundaryErrors.push(`buildDir=${buildDir} 与只读目标资料目录 ${dir}/ 重叠`)
    }
  }
  if (mode === 'deep' && !nonEmpty(record?.mode_audit?.reason)) {
    boundaryErrors.push('深层模式缺少授权审计理由 mode_audit.reason')
  }
  if (mode === null) {
    gates.push(gate('G4', 'Boundary', 'not_decidable', ['模式未锁定，无法判定净室/深层边界'],
      '先锁定模式，再检查边界'))
  } else if (boundaryErrors.length > 0) {
    gates.push(gate('G4', 'Boundary', 'fail', boundaryErrors,
      '净室移除源码类 capture 素材；构建目录必须与目标资料目录分离；深层模式记录授权理由'))
  } else {
    gates.push(gate('G4', 'Boundary', 'pass', [
      mode === 'clean-room' ? `clean-room：capture/ 无源码类素材，buildDir=${buildDir}` : `deep：授权理由已记录，buildDir=${buildDir}`,
    ]))
  }

  // G5 Checkability: checks/round-*.json must exist, parse, and every item must
  // be explicitly matched. Unknown verdicts are not treated as passing.
  const checkNames = (await listFiles(join(projectRoot, 'checks'))) ?? []
  const roundNames = checkNames.filter((name) => name.endsWith('.json'))
  const parsedChecks = []
  const checkErrors = []
  for (const file of roundNames) {
    const text = await readText(join(projectRoot, 'checks', file))
    if (text === null) { checkErrors.push(`${file} 无法读取`); continue }
    const parsed = parseChecks(file, text)
    if (parsed.error) checkErrors.push(parsed.error)
    else parsedChecks.push(parsed)
  }
  const allItems = parsedChecks.flatMap((round) => round.items)
  const unmatched = allItems.filter((item) => item.matched !== true)
  if (roundNames.length === 0) {
    gates.push(gate('G5', 'Checkability', 'not_decidable', ['checks/round-*.json 不存在'],
      '运行可重复检查并写入 checks/round-*.json 后再收敛'))
  } else if (checkErrors.length > 0) {
    gates.push(gate('G5', 'Checkability', 'fail', checkErrors, '修复检查文件格式，不能跳过损坏的检查'))
  } else if (allItems.length === 0) {
    gates.push(gate('G5', 'Checkability', 'fail', ['检查文件中没有任何检查项'],
      '为每条规格要求写出可判定的检查项'))
  } else if (unmatched.length > 0) {
    gates.push(gate('G5', 'Checkability', 'fail',
      unmatched.slice(0, 5).map((item) => `${item.name}: ${item.verdict ?? '未判定'}`),
      '修复未通过或无法判定的检查项并重新运行检查'))
  } else {
    gates.push(gate('G5', 'Checkability', 'pass', [`${parsedChecks.length} 轮检查，${allItems.length} 项全部 matched`]))
  }

  const failed = gates.filter((item) => item.status !== 'pass').map((item) => item.id)
  return {
    schema_version: '1.0',
    kind: 'forge.craft.gates',
    root: projectRoot,
    mode,
    passed: failed.length === 0,
    gates,
    failed,
    not_decidable: gates.filter((item) => item.status === 'not_decidable').map((item) => item.id),
    summary: `${gates.filter((item) => item.status === 'pass').length}/${gates.length} gates passed`,
  }
}

export default { evaluateCraftGates, classifyCapture }
