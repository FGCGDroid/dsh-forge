/**
 * 报告渲染（V2.0 规格 §10.3 质量门禁 + §5.3 证据纪律）。
 *
 * 硬约束：
 *   1. 报告的每条 finding 必须挂证据引用，且引用必须真实存在
 *   2. 状态与严重度分开；不得把推测写成事实
 *   3. 不提供"缺乏依据的总分"
 *   4. 必须包含"未分析内容"与"误报说明"
 */

import { evidence as makeEvidence, report as makeReport, REPORT_SECTIONS } from '../core/schema.js'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** 把表格单元格里的 | 转义，避免撑破 Markdown 表格 */
const cell = (value) => String(value ?? '').replace(/\|/g, '\\|')

/**
 * 构建并校验报告。
 *
 * @param {object} input 见 REPORT_SECTIONS
 * @returns {{ok: boolean, errors?: string[], report?: object}}
 */
export function buildReport(input) {
  const verdict = makeReport(input)
  if (!verdict.ok) return { ok: false, errors: verdict.errors }
  return { ok: true, report: verdict.value }
}

/**
 * 交叉校验：findings 引用的证据是否都真实存在于 evidenceIds。
 *
 * @param {object} report
 * @param {Iterable<string> | null} evidenceIds 已知证据 id 集合；null 表示无法校验（如实报未知）
 */
export function checkEvidenceRefs(report, evidenceIds) {
  const findings = Array.isArray(report?.findings) ? report.findings : []
  const refs = findings.flatMap((finding) => (Array.isArray(finding.evidence_ids) ? finding.evidence_ids : []))
  const unique = [...new Set(refs)]

  if (evidenceIds === null || evidenceIds === undefined) {
    return { checked: false, refs: unique, dangling: [], note: '没有提供证据集合，未能校验引用完整性' }
  }
  const known = new Set(evidenceIds)
  const dangling = unique.filter((ref) => !known.has(ref))
  return { checked: true, refs: unique, dangling, note: dangling.length === 0 ? '引用完整' : '存在失效引用' }
}

/** 渲染 Markdown */
export function renderMarkdown(report) {
  const lines = []
  lines.push(`# 分析报告：${report.subject?.name ?? '(未命名)'}`, '')

  lines.push('## 1. 分析对象', '')
  lines.push(`| 项 | 值 |`, `|---|---|`)
  lines.push(`| 名称 | ${cell(report.subject?.name)} |`)
  lines.push(`| 路径 | ${cell(report.subject?.path)} |`)
  lines.push(`| SHA-256 | \`${cell(report.hash)}\` |`, '')

  lines.push('## 2. 工具版本', '')
  for (const tool of Array.isArray(report.tool_versions) ? report.tool_versions : []) {
    lines.push(`- ${cell(tool.name)} ${cell(tool.version)}`)
  }
  lines.push('')

  lines.push('## 3. 分析时间', '', `- ${cell(report.analyzed_at)}`, '')

  lines.push('## 4. 分析范围', '')
  lines.push(`**已包含**：${(report.scope?.included ?? []).map(cell).join('、') || '（未声明）'}`)
  lines.push('', `**已排除**：${(report.scope?.excluded ?? []).map(cell).join('、') || '（未声明）'}`, '')

  lines.push('## 5. 检测规则', '')
  if ((report.rules ?? []).length === 0) lines.push('（无）')
  else {
    lines.push('| 规则 | 来源 | 版本 |', '|---|---|---|')
    for (const rule of report.rules) lines.push(`| ${cell(rule.id)} | ${cell(rule.source)} | ${cell(rule.version)} |`)
  }
  lines.push('')

  lines.push('## 6. 风险发现', '')
  if ((report.findings ?? []).length === 0) lines.push('未发现符合规则的问题。')
  else {
    lines.push('| 严重度 | 状态 | 标题 | 证据 |', '|---|---|---|---|')
    for (const finding of report.findings) {
      lines.push(`| ${cell(finding.severity)} | ${cell(finding.status)} | ${cell(finding.title)} | ${(finding.evidence_ids ?? []).map(cell).join('<br>')} |`)
    }
  }
  lines.push('')

  lines.push('## 7. 证据', '')
  if ((report.evidence ?? []).length === 0) lines.push('（无）')
  else for (const item of report.evidence) lines.push(`- \`${cell(item.id)}\` ${cell(item.claim)}（${cell(item.status)}）`)
  lines.push('')

  lines.push('## 8. 修复建议', '')
  const remedies = (report.findings ?? []).filter((finding) => typeof finding.remediation === 'string' && finding.remediation !== '')
  if (remedies.length === 0) lines.push('（无）')
  else for (const finding of remedies) lines.push(`- **${cell(finding.title)}**：${cell(finding.remediation)}`)
  lines.push('')

  lines.push('## 9. 未分析内容', '')
  if ((report.unanalyzed ?? []).length === 0) lines.push('（未声明；这不代表已全部分析）')
  else for (const item of report.unanalyzed) lines.push(`- ${cell(item.item ?? item)}：${cell(item.reason ?? '')}`)
  lines.push('')

  lines.push('## 10. 误报说明', '')
  if ((report.false_positives ?? []).length === 0) lines.push('（无）')
  else for (const item of report.false_positives) lines.push(`- ${cell(item)}`)
  lines.push('')

  lines.push('> 按规格要求不提供缺乏依据的总分：风险以上表的严重度与状态组合表达。', '')
  return lines.join('\n')
}

/** 渲染 JSON（带 schema_version 与派生统计，不含总分） */
export function renderJson(report) {
  const findings = Array.isArray(report.findings) ? report.findings : []
  const byStatus = {}
  for (const status of ['OBSERVED', 'DERIVED', 'INFERRED', 'UNKNOWN']) byStatus[status] = 0
  for (const finding of findings) {
    if (byStatus[finding.status] !== undefined) byStatus[finding.status] += 1
  }
  return JSON.stringify({
    report,
    derived: {
      findings: findings.length,
      by_status: byStatus,
      evidence: Array.isArray(report.evidence) ? report.evidence.length : 0,
      total_score: null,
      note: '按规格不提供总分；派生统计只做计数',
    },
  }, null, 2)
}

/** 支持的格式（HTML/SARIF 按规格属于"后续条件成熟"，明确拒绝） */
export const SUPPORTED_FORMATS = Object.freeze(['json', 'markdown'])

export function renderReport(report, format) {
  if (!SUPPORTED_FORMATS.includes(format)) {
    throw new Error(`不支持的格式：${format}。当前只实现 ${SUPPORTED_FORMATS.join(' / ')}；HTML 与 SARIF 属"条件成熟后再增加"，不会假装支持。`)
  }
  return format === 'json' ? renderJson(report) : renderMarkdown(report)
}

export { REPORT_SECTIONS, makeEvidence }
export const supportsEvidenceStatus = (status) => makeEvidence({ schema_version: '1.0', id: 'x', claim: 'x', status, source: { product: 'x' }, timestamp: 'x', limitations: [] }).ok
export const isReportShape = (value) => isObject(value) && REPORT_SECTIONS.every((section) => value[section] !== undefined)
