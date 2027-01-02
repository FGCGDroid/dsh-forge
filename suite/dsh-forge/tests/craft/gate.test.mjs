import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { evaluateCraftGates } from '../../src/engines/craft/gate.js'
import { gateTool } from '../../src/engines/craft/tools.js'

async function projectDir(extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'forge-gate-'))
  await mkdir(join(dir, 'app'), { recursive: true })
  await mkdir(join(dir, 'capture'), { recursive: true })
  await mkdir(join(dir, 'investigation'), { recursive: true })
  await mkdir(join(dir, 'checks'), { recursive: true })
  await writeFile(join(dir, 'craft.json'), JSON.stringify({ mode: 'clean-room', ...extra }), 'utf8')
  return dir
}

function specText(evidenceId = 'ev-1') {
  return [
    '# 行为规格：demo',
    '',
    '## 项目目标',
    `目标说明（${evidenceId}）[待确认]`,
    '',
    '## 功能清单',
    `- 功能一（${evidenceId}）`,
    '',
    '## 非功能需求',
    '- 性能：可重复检查',
    '',
    '## 架构设计',
    '- 独立重建工作区',
    '',
    '## 数据结构',
    '- 记录结构',
    '',
    '## 接口设计',
    '- 函数接口',
    '',
    '## 安全要求',
    '- 净室数据隔离',
    '',
    '## 测试要求',
    '- 运行白名单测试',
    '',
    '## 验收标准',
    '- 逐项检查通过',
    '',
    '## 风险和限制',
    '- 外部服务未验证',
    '',
  ].join('\n')
}

function evidenceLine(overrides = {}) {
  return JSON.stringify({
    schema_version: '1.0', id: 'ev-1', status: 'OBSERVED', claim: '捕获到页面文本',
    source: { product: 'craft-test' }, timestamp: '2026-12-31T00:00:00.000Z',
    environment: { os: 'test', runtime: 'node' }, limitations: [],
    location: { path: 'capture/page.txt' }, ...overrides,
  })
}

async function writeValid(project, extra = {}) {
  await writeFile(join(project, 'spec.md'), specText(), 'utf8')
  await writeFile(join(project, 'investigation', 'evidence.jsonl'), evidenceLine() + '\n', 'utf8')
  await writeFile(join(project, 'capture', 'page.txt'), 'visible text', 'utf8')
  await writeFile(join(project, 'checks', 'round-1.json'),
    JSON.stringify({ round: 1, items: [{ name: 'spec-1', matched: true }] }), 'utf8')
  if (extra.mode) {
    await writeFile(join(project, 'craft.json'), JSON.stringify({ mode: extra.mode, ...(extra.record ?? {}) }), 'utf8')
  }
}

test('craft_gate：干净工程五项门禁全部通过', async () => {
  const dir = await projectDir()
  try {
    await writeValid(dir)
    const result = await evaluateCraftGates(dir)
    assert.equal(result.passed, true, JSON.stringify(result))
    assert.deepEqual(result.failed, [])
    assert.deepEqual(result.not_decidable, [])
    assert.deepEqual(result.gates.map((item) => item.id), ['G1', 'G2', 'G3', 'G4', 'G5'])
    assert.ok(result.gates.every((item) => item.status === 'pass'))
    assert.equal(result.summary, '5/5 gates passed')

    const tool = gateTool()
    const toolResult = await tool.execute({ action: 'evaluate', path: dir })
    assert.equal(toolResult.passed, true, JSON.stringify(toolResult))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('craft_gate G1/G4：深层模式必须有审计授权理由', async () => {
  const dir = await projectDir({ mode: 'deep' })
  try {
    await writeValid(dir)
    let result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    assert.ok(result.failed.includes('G1'))
    assert.ok(result.failed.includes('G4'))
    assert.match(result.gates.find((item) => item.id === 'G1').details.join(' '), /mode_audit\.reason/)

    await writeFile(join(dir, 'craft.json'), JSON.stringify({
      mode: 'deep', mode_audit: { actor: 'tester', reason: '用户授权自测' },
    }), 'utf8')
    result = await evaluateCraftGates(dir)
    assert.equal(result.passed, true, JSON.stringify(result))
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('craft_gate G4：净室 capture 出现源码类素材必须拒绝', async () => {
  const dir = await projectDir()
  try {
    await writeValid(dir)
    await writeFile(join(dir, 'capture', 'leak.js'), 'export const leaked = true', 'utf8')
    const result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    const g4 = result.gates.find((item) => item.id === 'G4')
    assert.equal(g4.status, 'fail')
    assert.match(g4.details.join(' '), /leak\.js/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('craft_gate G4：构建目录与只读目标目录重叠必须拒绝', async () => {
  const dir = await projectDir({ buildDir: 'target/build' })
  try {
    await writeValid(dir)
    const result = await evaluateCraftGates(dir)
    const g4 = result.gates.find((item) => item.id === 'G4')
    assert.equal(g4.status, 'fail')
    assert.match(g4.details.join(' '), /重叠/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('craft_gate G2/G3：缺规格、缺证据或失效引用不得通过', async () => {
  const dir = await projectDir()
  try {
    await writeValid(dir)
    await rm(join(dir, 'spec.md'))
    let result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    assert.equal(result.gates.find((item) => item.id === 'G2').status, 'not_decidable')

    await writeFile(join(dir, 'spec.md'), specText('ev-missing'), 'utf8')
    result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    assert.ok(result.failed.includes('G2'))
    assert.ok(result.failed.includes('G3'))
    assert.match(result.gates.find((item) => item.id === 'G3').details.join(' '), /ev-missing/)

    await writeFile(join(dir, 'spec.md'), specText('ev-1'), 'utf8')
    await writeFile(join(dir, 'investigation', 'evidence.jsonl'), '{bad json}\n', 'utf8')
    result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    assert.equal(result.gates.find((item) => item.id === 'G3').status, 'fail')
    assert.match(result.gates.find((item) => item.id === 'G3').details.join(' '), /第 1 行/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('craft_gate G3：只有 INFERRED 证据时不能建立规格', async () => {
  const dir = await projectDir()
  try {
    await writeValid(dir)
    const inferred = JSON.parse(evidenceLine({
      status: 'INFERRED', location: undefined, inference_basis: '推测',
      alternatives: ['另一解释'], verification: ['再观察'],
    }))
    await writeFile(join(dir, 'investigation', 'evidence.jsonl'), JSON.stringify(inferred) + '\n', 'utf8')
    const result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    const g3 = result.gates.find((item) => item.id === 'G3')
    assert.equal(g3.status, 'fail')
    assert.match(g3.details.join(' '), /OBSERVED 或 DERIVED/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('craft_gate G5：检查项失败或无法判定时不得收敛', async () => {
  const dir = await projectDir()
  try {
    await writeValid(dir)
    await writeFile(join(dir, 'checks', 'round-1.json'),
      JSON.stringify({ round: 1, items: [{ name: 'spec-1', verdict: 'pass' }, { name: 'spec-2', verdict: 'fail' }] }), 'utf8')
    let result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    assert.equal(result.gates.find((item) => item.id === 'G5').status, 'fail')
    assert.match(result.gates.find((item) => item.id === 'G5').details.join(' '), /spec-2/)

    await writeFile(join(dir, 'checks', 'round-1.json'), JSON.stringify({
      round: 1, items: [{ name: 'spec-1', verdict: 'pass' }, { name: 'spec-2', verdict: 'maybe' }],
    }), 'utf8')
    result = await evaluateCraftGates(dir)
    assert.equal(result.passed, false)
    assert.match(result.gates.find((item) => item.id === 'G5').details.join(' '), /spec-2/)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
