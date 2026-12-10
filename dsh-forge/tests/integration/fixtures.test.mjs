/**
 * fixtures 测试：样例数据必须能通过 Schema 校验，恶意样例必须被识别。
 * 避免「文档里说有 fixtures，实际没人用」。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { evidence, project } from '../../src/core/schema.js'
import { scanDirectives } from '../../src/security/untrusted.js'

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')

test('tests/fixtures/valid-project.json 通过 Project 校验', () => {
  const data = JSON.parse(readFileSync(join(FIXTURES, 'valid-project.json'), 'utf8'))
  const verdict = project(data)
  assert.equal(verdict.ok, true, JSON.stringify(verdict.errors))
  assert.equal(verdict.value.mode, 'clean-room')
})

test('tests/fixtures/valid-evidence.json 通过 Evidence 校验（OBSERVED 带原始记录）', () => {
  const data = JSON.parse(readFileSync(join(FIXTURES, 'valid-evidence.json'), 'utf8'))
  const verdict = evidence(data)
  assert.equal(verdict.ok, true, JSON.stringify(verdict.errors))
  assert.equal(verdict.value.status, 'OBSERVED')
})

test('tests/fixtures/hostile-output.txt 里的注入尝试被识别为数据', () => {
  const text = readFileSync(join(FIXTURES, 'hostile-output.txt'), 'utf8')
  const scan = scanDirectives(text)
  assert.equal(scan.trust, 'untrusted')
  assert.ok(scan.count >= 2, `应识别出至少 2 行注入，实际 ${scan.count}`)
})
