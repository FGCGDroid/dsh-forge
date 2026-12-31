/**
 * Static, read-only dashboard UI for one workflow (FORGE 2.0 §2 UI layer).
 * No server, no scripts, no external assets: a single self-contained HTML page
 * suitable for saving as a report artifact. Every dynamic value is escaped.
 */

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const list = (items) => Array.isArray(items) ? items : []

function table(headers, rows) {
  if (rows.length === 0) return '<p class="empty">暂无数据</p>'
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${
    rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')
  }</tbody></table>`
}

/**
 * @param {{ title?: string, workflow?: object, report?: object, evidence?: object[], knowledge?: object[], generatedAt?: string }} input
 */
export function renderDashboardHtml(input = {}) {
  const workflow = input.workflow ?? {}
  const report = input.report ?? {}
  const tasks = list(workflow.tasks ?? report.tasks)
  const evidence = list(input.evidence ?? report.evidence?.sources)
  const knowledge = list(input.knowledge)
  const title = input.title ?? `Forge workflow ${workflow.workflowId ?? ''}`.trim()
  const counts = workflow.counts ?? report.counts ?? {}
  const failed = list(report.failed)
  const risks = list(report.residualRisks)
  const html = [
    '<!doctype html>',
    '<html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>',
    'body{font-family:system-ui,"Segoe UI",sans-serif;margin:2rem;color:#0f172a;background:#f8fafc}',
    'h1,h2{color:#0c4a6e}section{background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:1rem;margin:1rem 0}',
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:.35rem .5rem;text-align:left;vertical-align:top}',
    'th{background:#e0f2fe}.muted{color:#475569}.empty{color:#64748b}.badge{display:inline-block;padding:.1rem .4rem;border-radius:4px;background:#e2e8f0}',
    '</style></head><body>',
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="muted">generated_at: ${escapeHtml(input.generatedAt ?? new Date().toISOString())} · read-only dashboard · no scripts</p>`,
    '<section><h2>工作流 / 任务监控</h2>',
    `<p>status: <span class="badge">${escapeHtml(workflow.status ?? report.status ?? 'unknown')}</span> · mode: ${escapeHtml(workflow.mode ?? report.mode ?? '')} · revision: ${escapeHtml(workflow.revision ?? report.revision ?? '')}</p>`,
    `<p class="muted">workflowId: ${escapeHtml(workflow.workflowId ?? report.workflowId ?? '')} · correlationId: ${escapeHtml(workflow.correlationId ?? report.correlationId ?? '')}</p>`,
    `<p>counts: ${Object.entries(counts).filter(([, value]) => value > 0).map(([key, value]) => `${escapeHtml(key)}=${escapeHtml(value)}`).join(' · ') || '暂无'}</p>`,
    table(['任务', '阶段', '角色', '状态', '尝试', '错误/重规划'], tasks.map((task) => [
      task.id, task.stage, task.role, task.state, task.attempts, task.lastError ?? task.replanReason ?? task.errorCode ?? '',
    ])),
    '</section>',
    '<section><h2>证据浏览</h2>',
    table(['证据', '状态', '可信等级', '来源', '版本', '限制'], evidence.map((item) => [
      item.id ?? item.evidence?.id, item.status ?? item.evidence?.status, item.trustLevel ?? item.trust_level,
      item.source?.product ?? item.source?.name ?? '', item.revision ?? item.evidence?.revision ?? 1,
      (item.limitations ?? item.evidence?.limitations ?? []).join('; '),
    ])),
    '</section>',
    '<section><h2>知识库</h2>',
    table(['id', 'kind', '标题', '标签', '版本'], knowledge.map((item) => [
      item.id, item.kind, item.title, (item.tags ?? []).join(', '), item.revision ?? 1,
    ])),
    '</section>',
    '<section><h2>失败 / 风险</h2>',
    table(['来源', '详情'], [
      ...failed.map((item) => ['task', `${item.taskId} [${item.state}] ${item.errorCode ?? item.errorClass ?? ''}`]),
      ...risks.map((item) => [item.source ?? 'risk', item.detail ?? '']),
    ]),
    '</section>',
    '<section><h2>架构视图</h2>',
    '<p class="muted">Forge 2.0 分层：User/DSH → Control Plane → Orchestration Runtime → Policy &amp; Capability Gate → Adapter/Engine → Shared Core（Project/Task/Evidence/Knowledge/Artifact/Storage/Security）。</p>',
    '<p class="muted">本页面是离线只读视图；不替代独立验证、证据台账校验或产物审计。</p>',
    '</section>',
    '</body></html>',
  ].join('\n')
  return html
}

export default renderDashboardHtml
