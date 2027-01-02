import test from 'node:test'
import assert from 'node:assert/strict'
import { renderDashboardHtml } from '../../src/ui/dashboard.js'

test('离线 dashboard 包含任务/证据/知识/风险/架构视图并转义动态内容', () => {
  const html = renderDashboardHtml({
    workflow: {
      workflowId: 'wf-1', mode: 'hybrid', status: 'running', revision: 2, correlationId: 'corr-1',
      counts: { SUCCEEDED: 2, FAILED: 1, READY: 0 },
      tasks: [
        { id: 'wf-1:spec', stage: 'spec', role: 'architect', state: 'SUCCEEDED', attempts: 1 },
        { id: 'wf-1:build', stage: 'build', role: 'developer', state: 'FAILED', attempts: 2, lastError: '<img src=x onerror=alert(1)>' },
      ],
    },
    report: {
      failed: [{ taskId: 'wf-1:build', state: 'FAILED', errorCode: 'VERIFICATION_FAILED' }],
      residualRisks: [{ source: 'spec', detail: 'bound evidence changed' }],
    },
    evidence: [{
      id: 'ev-<1>', status: 'OBSERVED', trustLevel: 'observed', source: { product: 'rea' },
      revision: 3, limitations: ['fixture only'],
    }],
    knowledge: [{ id: 'k-1', kind: 'fact', title: '页面结构', tags: ['ui', 'layout'], revision: 2 }],
    generatedAt: '2026-12-31T00:00:00.000Z',
  })
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /Content-Security-Policy/)
  assert.match(html, /工作流 \/ 任务监控/)
  assert.match(html, /证据浏览/)
  assert.match(html, /知识库/)
  assert.match(html, /失败 \/ 风险/)
  assert.match(html, /架构视图/)
  assert.match(html, /corr-1/)
  assert.match(html, /k-1/)
  assert.match(html, /SUCCEEDED=2/)
  assert.equal(html.includes('<script'), false, 'dashboard 不得包含脚本标签')
  assert.equal(html.includes('<img src=x'), false, '动态内容必须转义')
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.match(html, /ev-&lt;1&gt;/)
})
