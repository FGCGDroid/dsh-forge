import test from 'node:test'
import assert from 'node:assert/strict'
import { validateJsonSchema } from '../../src/adapters/schema-validate.js'

test('JSON Schema 校验：类型、枚举、范围、对象与数组约束', () => {
  const schema = {
    type: 'object', additionalProperties: false,
    required: ['name', 'mode', 'count', 'items'],
    properties: {
      name: { type: 'string', minLength: 2, maxLength: 10, pattern: '^[a-z]+$' },
      mode: { enum: ['clean-room', 'deep'] },
      count: { type: 'integer', minimum: 1, maximum: 5, exclusiveMaximum: 6 },
      items: { type: 'array', minItems: 1, maxItems: 2, items: { type: 'string' } },
      flags: { type: 'array', items: { type: 'boolean' } },
      value: { oneOf: [{ type: 'string' }, { type: 'number' }] },
    },
  }
  assert.equal(validateJsonSchema(schema, {
    name: 'abc', mode: 'deep', count: 3, items: ['x'], flags: [true, false], value: 1,
  }).ok, true)
  const bad = validateJsonSchema(schema, {
    name: 'A', mode: 'other', count: 6, items: ['x', 'y', 'z'], extra: true, value: true,
  })
  assert.equal(bad.ok, false)
  for (const fragment of ['additional property not allowed', 'does not match pattern', 'value is not in enum',
    'above maximum', 'more than maxItems', 'must match exactly one schema']) {
    assert.ok(bad.errors.some((message) => message.includes(fragment)), `缺少错误：${fragment}`)
  }
  assert.equal(validateJsonSchema({ type: 'string' }, 1).ok, false)
  assert.equal(validateJsonSchema({ anyOf: [{ type: 'string' }, { type: 'null' }] }, null).ok, true)
})

test('JSON Schema additionalProperties=false 在没有 properties 时同样生效', () => {
  const result = validateJsonSchema({ type: 'object', additionalProperties: false }, { unexpected: true })
  assert.equal(result.ok, false)
  assert.match(result.errors[0], /additional property/)
})
