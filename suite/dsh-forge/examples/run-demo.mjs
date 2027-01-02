/**
 * 最小可运行示例（规格 §13.2）。
 * 不联网、不执行外部工具、不写文件；只跑契约。
 */

import { SCHEMA_VERSION, evidence, project, task } from '../src/core/schema.js'
import { recoverable, transition } from '../src/core/task.js'
import { decide, grantApproval } from '../src/security/policy.js'
import { buildReport, renderReport } from '../src/reports/report.js'

const line = (title) => console.log(`\n=== ${title} ===`)

line('1. 枚举与版本')
console.log('schema_version:', SCHEMA_VERSION)
console.log('证据状态: OBSERVED / DERIVED / INFERRED / UNKNOWN')
console.log('任务状态: CREATED / VALIDATING / READY / RUNNING / NEEDS_APPROVAL / PAUSED / SUCCEEDED / FAILED / REJECTED / CANCELLED')

line('2. 证据校验')
const good = evidence({
  schema_version: SCHEMA_VERSION,
  id: 'ev-000001',
  source: { product: 'craft' },
  claim: '设置页有 3 个输入框',
  status: 'OBSERVED',
  timestamp: '2026-12-10T00:00:00Z',
  location: { path: 'capture/settings.png' },
  limitations: ['未验证移动端布局'],
})
console.log('合法证据:', good.ok)

const bad = evidence({ schema_version: SCHEMA_VERSION, id: 'ev-000002', claim: '猜的', status: 'INFERRED', source: { product: 'craft' }, timestamp: 'x', limitations: [] })
console.log('非法证据被拒:', !bad.ok, '→', bad.errors.slice(0, 3))

line('3. 任务状态机')
let state = transition({ id: 'T1', status: null, history: [], runs: [] }, { to: 'CREATED' }).state
for (const step of [{ to: 'VALIDATING' }, { to: 'READY' }, { to: 'RUNNING', runId: 'run-1' }, { to: 'SUCCEEDED' }]) {
  const result = transition(state, step)
  console.log(`  ${step.to}:`, result.ok ? 'ok' : result.error)
  if (result.ok) state = result.state
}
const illegal = transition(state, { to: 'RUNNING', runId: 'run-2' })
console.log('  终态后再迁移:', illegal.ok ? '竟被允许（不应该）' : `被拒（${illegal.error}）`)
console.log('  可恢复性:', recoverable(state))

line('4. 策略与审批')
console.log('  未登记动作:', decide({ action: 'shell.exec' }))
console.log('  写操作（未审批）:', decide({ action: 'project.init', scope: 'p1' }).reason_code)
const granted = grantApproval({ action: 'project.init', scope: 'p1' })
console.log('  签发审批后:', decide({ action: 'project.init', scope: 'p1', approval: granted.approval }).decision)
console.log('  改参数重放:', decide({ action: 'project.init', scope: 'p2', approval: granted.approval }).reason_code)

line('5. 报告')
const built = buildReport({
  schema_version: SCHEMA_VERSION,
  subject: { name: 'demo', path: 'demo.apk' },
  hash: 'a'.repeat(64),
  tool_versions: [{ name: 'dsh-rea-workbench', version: '1.4.0' }],
  analyzed_at: '2026-12-10T00:00:00Z',
  scope: { included: ['AndroidManifest.xml'], excluded: [] },
  rules: [],
  findings: [{ title: '示例发现', severity: 'low', status: 'OBSERVED', evidence_ids: ['ev-000001'] }],
  evidence: [good.value],
  remediation: [],
  unanalyzed: [],
  false_positives: [],
})
console.log('报告构建:', built.ok)
if (built.ok) {
  const md = renderReport(built.report, 'markdown')
  console.log(md.split('\n').slice(0, 12).join('\n'))
  console.log('…（完整渲染见 renderReport）')
}

console.log('\n完成：以上全部是纯本地契约运算，没有联网、没有执行外部工具、没有写文件。')
