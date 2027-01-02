/**
 * 报告渲染测试（规格：十一项内容、证据引用、不给总分、不支持 HTML/SARIF）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { SCHEMA_VERSION } from '../../src/core/schema.js'
import { SUPPORTED_FORMATS, buildReport, checkEvidenceRefs, renderJson, renderMarkdown, renderReport } from '../../src/reports/report.js'

const evidence = {
  schema_version: SCHEMA_VERSION,
  id: 'ev-000001',
  source: { product: 'rea' },
  claim: '导出组件',
  status: 'OBSERVED',
  timestamp: '2026-12-10T00:00:00Z',
  location: { path: 'AndroidManifest.xml' },
  limitations: [],
}

const goodReport = () => ({
  schema_version: SCHEMA_VERSION,
  subject: { name: 'sample.apk', path: 'inputs/sample.apk' },
  hash: 'a'.repeat(64),
  tool_versions: [{ name: 'dsh-rea-workbench', version: '1.4.0' }],
  analyzed_at: '2026-12-10T00:00:00Z',
  scope: { included: ['AndroidManifest.xml'], excluded: ['native/**'] },
  rules: [{ id: 'REA-PERM-001', source: 'builtin', version: '1' }],
  findings: [{
    title: '导出组件无权限保护',
    severity: 'high',
    status: 'OBSERVED',
    evidence_ids: ['ev-000001'],
    remediation: '加 android:exported="false" 或签名级权限',
  }],
  evidence: [evidence],
  remediation: [],
  unanalyzed: [{ item: 'native/**', reason: '未调度二进制适配器（未实现）' }],
  false_positives: ['正则类规则可能误报'],
})

test('buildReport：合格报告通过', () => {
  const built = buildReport(goodReport())
  assert.equal(built.ok, true, JSON.stringify(built.errors))
})

test('buildReport：无证据的 finding 被拒（不得把推测写成事实）', () => {
  const bad = goodReport()
  bad.findings = [{ ...bad.findings[0], evidence_ids: [] }]
  const built = buildReport(bad)
  assert.equal(built.ok, false)
  assert.ok(built.errors.some((e) => e.includes('证据')))
})

test('checkEvidenceRefs：失效引用被发现', () => {
  const report = goodReport()
  report.findings = [{ ...report.findings[0], evidence_ids: ['ev-000001', 'ev-999999'] }]
  const result = checkEvidenceRefs(report, ['ev-000001'])
  assert.equal(result.checked, true)
  assert.deepEqual(result.dangling, ['ev-999999'])
})

test('checkEvidenceRefs：没有证据集合时如实报"未校验"', () => {
  const result = checkEvidenceRefs(goodReport(), null)
  assert.equal(result.checked, false)
  assert.match(result.note, /未能校验/)
})

test('renderMarkdown：包含十一项小节与"不给总分"说明', () => {
  const md = renderMarkdown(goodReport())
  for (const heading of ['## 1. 分析对象', '## 2. 工具版本', '## 3. 分析时间', '## 4. 分析范围',
    '## 5. 检测规则', '## 6. 风险发现', '## 7. 证据', '## 8. 修复建议',
    '## 9. 未分析内容', '## 10. 误报说明']) {
    assert.ok(md.includes(heading), `缺小节 ${heading}`)
  }
  assert.match(md, /不提供缺乏依据的总分/)
  assert.match(md, /ev-000001/)
})

test('renderJson：派生统计只有计数，total_score 为 null', () => {
  const parsed = JSON.parse(renderJson(goodReport()))
  assert.equal(parsed.derived.total_score, null)
  assert.equal(parsed.derived.findings, 1)
  assert.equal(parsed.derived.by_status.OBSERVED, 1)
  assert.equal(parsed.derived.by_status.UNKNOWN, 0)
})

test('renderReport：只支持 json / markdown，HTML 与 SARIF 明确拒绝', () => {
  assert.deepEqual([...SUPPORTED_FORMATS], ['json', 'markdown'])
  assert.equal(typeof renderReport(goodReport(), 'markdown'), 'string')
  for (const format of ['html', 'sarif']) {
    assert.throws(() => renderReport(goodReport(), format), /不支持的格式.*条件成熟/s)
  }
})

test('Markdown 表格单元格里的 | 被转义', () => {
  const report = goodReport()
  report.subject = { name: 'a|b', path: 'p|q' }
  const md = renderMarkdown(report)
  assert.ok(md.includes('a\\|b'))
})
