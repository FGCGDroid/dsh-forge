/**
 * 日志字段与脱敏（规格 §12.1 / §6.5）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { LOG_LEVELS, REDACTION_RULE_VERSION, createLogger, record, redact } from '../../src/logging/logger.js'

test('§12.1 字段表：一条记录含全部必需字段', () => {
  const entry = record({
    level: 'WARN',
    component: 'security/policy',
    event: 'policy.deny',
    now: 0,
    fields: {
      project_id: 'p1', task_id: 't1', run_id: 'r1', adapter_id: 'jadx',
      decision: 'DENY', reason_code: 'ACTION_NOT_REGISTERED',
      duration_ms: 12, artifact_ids: ['a1', 'a2'],
    },
  })

  assert.equal(entry.timestamp, '1970-01-01T00:00:00.000Z', '时间必须是 UTC ISO')
  assert.equal(entry.level, 'WARN')
  assert.equal(entry.component, 'security/policy')
  assert.equal(entry.event, 'policy.deny')
  assert.equal(entry.project_id, 'p1')
  assert.equal(entry.task_id, 't1')
  assert.equal(entry.run_id, 'r1')
  assert.equal(entry.adapter_id, 'jadx')
  assert.equal(entry.decision, 'DENY')
  assert.equal(entry.reason_code, 'ACTION_NOT_REGISTERED')
  assert.equal(entry.duration_ms, 12)
  assert.deepEqual(entry.artifact_ids, ['a1', 'a2'])
  assert.equal(entry.redaction, null, '没有敏感内容时不标脱敏')
})

test('非法 level 退化为 INFO，不抛错', () => {
  assert.equal(record({ level: 'TRACE' }).level, 'INFO')
  assert.deepEqual([...LOG_LEVELS], ['DEBUG', 'INFO', 'WARN', 'ERROR'])
})

test('脱敏：键名命中与值形态命中都会被替换', () => {
  const input = {
    api_key: 'sk-aaaaaaaaaaaaaaaaaaaaaaaa',
    password: 'hunter2',
    headers: { authorization: 'Bearer xyz' },
    nested: { cookie: 'session=1' },
    plain: 'AKIAIOSFODNN7EXAMPLE',
  }
  const clean = redact(input)
  const text = JSON.stringify(clean)

  assert.equal(clean.api_key, '[REDACTED]')
  assert.equal(clean.password, '[REDACTED]')
  assert.equal(clean.headers.authorization, '[REDACTED]')
  assert.equal(clean.nested.cookie, '[REDACTED]')
  assert.equal(text.includes('AKIAIOSFODNN7EXAMPLE'), false, '值形态也要打码')
  assert.equal(text.includes('hunter2'), false)
})

test('脱敏不修改入参', () => {
  const input = { token: 'abc' }
  redact(input)
  assert.equal(input.token, 'abc')
})

test('循环引用不炸，标记为 CIRCULAR', () => {
  const input = { name: 'x' }
  input.self = input
  const clean = redact(input)
  assert.equal(clean.name, 'x')
  assert.equal(clean.self, '[CIRCULAR]')
})

test('记录里有敏感内容时标注脱敏规则版本', () => {
  const entry = record({ event: 'e', fields: { token: 'secret-value' } })
  assert.equal(entry.redaction, REDACTION_RULE_VERSION)
  assert.equal(entry.token, '[REDACTED]')
})

test('logger 四个级别都可用，字段平铺在顶层', () => {
  const lines = []
  const logger = createLogger({ sink: (entry) => lines.push(entry), component: 'test' })

  logger.debug('a', { x: 1 })
  logger.info('b', { task_id: 't' })
  logger.warn('c', { reason_code: 'R' })
  logger.error('d', { duration_ms: 5 })

  assert.deepEqual(lines.map((line) => line.level), ['DEBUG', 'INFO', 'WARN', 'ERROR'])
  assert.equal(lines[0].x, 1)
  assert.equal(lines[1].task_id, 't')
  assert.equal(lines[2].reason_code, 'R')
  assert.equal(lines[3].duration_ms, 5)
})

test('sink 抛错时如实返回失败，不假装写入成功', () => {
  const logger = createLogger({ sink: () => { throw new Error('disk full') } })
  const result = logger.info('e', {})
  assert.equal(result.ok, false)
  assert.match(result.error, /sink/)
})
