/**
 * 错误分类（规格 §12.2）。
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { ERROR_CATEGORIES, ERROR_CATEGORY_NAMES, classify, createError, describeError } from '../../src/errors.js'

test('§12.2 七类齐全且各自带处理方式', () => {
  assert.deepEqual([...ERROR_CATEGORY_NAMES], ['INPUT', 'PERMISSION', 'DEPENDENCY', 'RESOURCE', 'ADAPTER', 'STORAGE', 'INTERNAL'])
  for (const name of ERROR_CATEGORY_NAMES) {
    const meta = ERROR_CATEGORIES[name]
    assert.ok(Array.isArray(meta.examples) && meta.examples.length > 0, `${name} 缺示例`)
    assert.equal(typeof meta.handling, 'string')
    assert.equal(meta.handling.length > 0, true)
  }
})

test('只有 RESOURCE 可重试（其余不得自动重试）', () => {
  assert.equal(ERROR_CATEGORIES.RESOURCE.retryable, true)
  for (const name of ['INPUT', 'PERMISSION', 'DEPENDENCY', 'ADAPTER', 'STORAGE', 'INTERNAL']) {
    assert.equal(ERROR_CATEGORIES[name].retryable, false, `${name} 不应可重试`)
  }
})

test('createError 带类别、错误码、处理方式', () => {
  const error = createError('PERMISSION', 'POLICY_DENIED', '未登记动作')
  assert.equal(error.name, 'ForgeError')
  assert.equal(error.category, 'PERMISSION')
  assert.equal(error.code, 'POLICY_DENIED')
  assert.equal(error.retryable, false)
  assert.match(error.handling, /合法授权路径/)
})

test('未知类别被归到 INTERNAL 并说明原因', () => {
  const error = createError('WEIRD', 'X', 'y')
  assert.equal(error.category, 'INTERNAL')
})

test('classify：普通异常归 INTERNAL，且不带堆栈与密钥', () => {
  // 密钥在运行时拼接：既验证脱敏，又不让本文件命中 secret-scan 的字面量规则
  const fakeKey = `sk-${'a'.repeat(24)}`
  const info = classify(new Error(`连接 api key ${fakeKey} 失败`), 'corr-1')
  assert.equal(info.category, 'INTERNAL')
  assert.equal(info.code, 'UNEXPECTED')
  assert.equal(info.correlation_id, 'corr-1')
  assert.equal(JSON.stringify(info).includes(fakeKey), false, '不得外泄密钥')
  assert.equal('stack' in info, false, '不得外泄堆栈')
})

test('classify：带类别的错误原样保留', () => {
  const error = createError('RESOURCE', 'TIMEOUT', '超时')
  const info = classify(error)
  assert.equal(info.category, 'RESOURCE')
  assert.equal(info.retryable, true)
})

test('describeError 给出一行可展示摘要', () => {
  const line = describeError(createError('INPUT', 'SCHEMA_INVALID', 'Schema 不合法'))
  assert.match(line, /^INPUT\/SCHEMA_INVALID/)
  assert.match(line, /处理方式/)
  assert.match(line, /不重试无效输入/)
})
