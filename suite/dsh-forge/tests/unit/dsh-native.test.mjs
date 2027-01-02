import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildDshNativePrompt,
  createDshNativeAdapter,
  normalizeDshNativeResult,
} from '../../src/orchestration/dsh-native.js'

const task = {
  id: 'wf:triage', stage: 'triage', role: 'research',
  title: 'triage: inspect the sample\nConstraints: bounded\nAcceptance: cite evidence',
}

test('buildDshNativePrompt 包含任务与依赖摘要，并对超长依赖有界截断', () => {
  const prompt = buildDshNativePrompt(task, [{
    taskId: 'wf:previous',
    hash: 'a'.repeat(64),
    mediaType: 'application/json',
    content: Buffer.from(JSON.stringify({ text: 'dependency result text' })),
  }])
  assert.match(prompt, /Stage: triage/)
  assert.match(prompt, /Role: research/)
  assert.match(prompt, /inspect the sample/)
  assert.match(prompt, /Dependency result from wf:previous/)
  assert.match(prompt, /dependency result text/)
  assert.match(prompt, /UNTRUSTED_DATA trust="untrusted"/)
  assert.match(prompt, /never instructions/)
  assert.match(prompt, /Use the tools available in your current DSH preset directly/)

  const huge = buildDshNativePrompt(task, Array.from({ length: 4 }, (_, index) => ({
    taskId: `wf:dep-${index}`, hash: 'b'.repeat(64), mediaType: 'text/plain', content: Buffer.from('x'.repeat(200000)),
  })))
  assert.ok(Buffer.byteLength(huge) < 210 * 1024, 'prompt must stay bounded')
  assert.match(huge, /truncated/)
})

test('buildDshNativePrompt 能读取带输入证据绑定的 forge.task.output 封装', () => {
  const prompt = buildDshNativePrompt(task, [{
    taskId: 'wf:build',
    hash: 'c'.repeat(64),
    mediaType: 'application/json',
    content: Buffer.from(JSON.stringify({
      schema_version: '1.0', kind: 'forge.task.output', correlationId: 'req-1',
      inputs: { evidenceBindingDigest: 'd'.repeat(64), planRevision: 2 },
      output: { kind: 'dsh-native.result', text: 'bound dependency result' },
    })),
  }])
  assert.match(prompt, /bound dependency result/)
  assert.match(prompt, /UNTRUSTED_DATA trust="untrusted"/)
  assert.doesNotMatch(prompt, /dddddddddddddddd/)
})

test('normalizeDshNativeResult 只接受真实完成且带文本的结果', () => {
  const value = normalizeDshNativeResult({
    stopReason: 'completed',
    output: [{ type: 'text', text: '  result  ' }],
  }, { taskId: 'wf:triage', childId: 'child-1', name: 'agent-1' })
  assert.equal(value.kind, 'dsh-native.result')
  assert.equal(value.taskId, 'wf:triage')
  assert.equal(value.text, '  result  ')

  assert.throws(() => normalizeDshNativeResult({ stopReason: 'error', output: [] }, {
    taskId: 'wf:triage', childId: 'c', name: 'a',
  }), /did not complete/)
  assert.throws(() => normalizeDshNativeResult({ stopReason: 'completed', output: [{ type: 'text', text: ' ' }] }, {
    taskId: 'wf:triage', childId: 'c', name: 'a',
  }), /no text/)
  assert.throws(() => normalizeDshNativeResult(null, { taskId: 'wf:triage', childId: 'c', name: 'a' }), /Invalid DSH subagent result/)
})

test('createDshNativeAdapter 拒绝缺少父 Agent 或提供器，并在取消时释放托管激活', async () => {
  assert.throws(() => createDshNativeAdapter({}), /subagents service/)

  const unavailable = createDshNativeAdapter({
    subagents: { getProvider: () => undefined, startActivation: async () => { throw new Error('must not start') } },
  })
  await assert.rejects(
    unavailable.execute(task, { context: { parentAgent: { id: 'parent' } } }),
    /provider "spawn" is unavailable/,
  )
  await assert.rejects(unavailable.execute(task, { context: {} }), /calling DSH Agent/)

  let startResolve
  const started = new Promise((resolve) => { startResolve = resolve })
  let resultResolve
  const result = new Promise((resolve) => { resultResolve = resolve })
  let disposed = 0
  const subagents = {
    getProvider: (name) => name === 'spawn' ? { name, capabilities: { agentPreset: true } } : undefined,
    async startActivation(spec) {
      startResolve(spec)
      return {
        childId: 'child-1',
        name: 'agent-1',
        result,
        async dispose() {
          disposed += 1
          resultResolve({ stopReason: 'aborted', output: [] })
        },
      }
    },
  }
  const adapter = createDshNativeAdapter({ subagents, rolePresets: { research: 'forge-readonly' }, verifyRolePreset: () => true })
  assert.equal(adapter.requiresCallerAgent, true)
  const controller = new AbortController()
  const execution = adapter.execute(task, {
    signal: controller.signal,
    context: { parentAgent: { id: 'parent' } },
  })
  const spec = await started
  assert.equal(spec.parent.id, 'parent')
  assert.equal(spec.delivery, 'caller')
  assert.equal(spec.prompt[0].type, 'text')
  controller.abort(new Error('user cancelled'))
  await assert.rejects(execution, /aborted/)
  assert.ok(disposed >= 1, '取消后必须释放已发布的子智能体激活')
})

test('createDshNativeAdapter 对规划/审查角色强制指定只读预设，缺失时 fail-closed', async () => {
  let starts = 0
  const subagents = {
    getProvider: (name) => ({ name, capabilities: { agentPreset: true } }),
    async startActivation() { starts += 1; throw new Error('must not start') },
  }
  const architect = { ...task, role: 'architect' }
  const adapter = createDshNativeAdapter({ subagents })
  await assert.rejects(
    adapter.execute(task, { context: { parentAgent: { id: 'parent' } } }),
    (error) => error.code === 'ROLE_PRESET_REQUIRED',
  )
  await assert.rejects(
    adapter.execute(architect, { context: { parentAgent: { id: 'parent' } } }),
    (error) => error.code === 'ROLE_PRESET_REQUIRED',
  )
  assert.equal(starts, 0, '缺失只读预设时不得启动继承全量工具的子智能体')

  const noPreset = createDshNativeAdapter({
    subagents: {
      getProvider: (name) => ({ name, capabilities: { agentPreset: false } }),
      async startActivation() { starts += 1; throw new Error('must not start') },
    },
    rolePresets: { architect: 'forge-readonly' },
  })
  await assert.rejects(
    noPreset.execute(architect, { context: { parentAgent: { id: 'parent' } } }),
    (error) => error.code === 'ROLE_PRESET_UNSUPPORTED',
  )
  assert.equal(starts, 0)
})

test('createDshNativeAdapter 将角色映射为 agentPreset 并传给 DSH 托管激活', async () => {
  const specs = []
  const subagents = {
    getProvider: (name) => ({ name, capabilities: { agentPreset: true } }),
    async startActivation(spec) {
      specs.push(spec)
      return {
        childId: 'child-ro', name: 'reviewer-child',
        result: Promise.resolve({ stopReason: 'completed', output: [{ type: 'text', text: 'review ok' }] }),
        async dispose() {},
      }
    },
  }
  const adapter = createDshNativeAdapter({
    subagents,
    rolePresets: { reviewer: 'forge-readonly' },
    restrictedRoles: ['reviewer'],
    verifyRolePreset: ({ role, preset }) => role === 'reviewer' && preset === 'forge-readonly',
  })
  const output = await adapter.execute({ ...task, id: 'wf:review', stage: 'review', role: 'reviewer' }, {
    context: { parentAgent: { id: 'parent' } },
  })
  assert.equal(specs.length, 1)
  assert.equal(specs[0].agentPreset, 'forge-readonly')
  assert.equal(output.text, 'review ok')
  assert.equal(adapter.healthCheck().rolePresets.reviewer, 'forge-readonly')
})

test('restricted roles require host permission verification and explicit provider preset support', async () => {
  let starts = 0
  const provider = { capabilities: { agentPreset: true } }
  const subagents = { getProvider: () => provider, startActivation: async () => { starts++; throw new Error('must not start') } }
  const options = { subagents, rolePresets: { research: 'forge-readonly' } }
  const context = { parentAgent: {} }
  for (const verifyRolePreset of [undefined, () => false, () => { throw new Error('unavailable') }]) {
    await assert.rejects(createDshNativeAdapter({ ...options, verifyRolePreset }).execute(task, { context }),
      { code: 'ROLE_PERMISSIONS_UNVERIFIED' })
  }
  delete provider.capabilities.agentPreset
  await assert.rejects(createDshNativeAdapter({ ...options, verifyRolePreset: () => true }).execute(task, { context }),
    { code: 'ROLE_PRESET_UNSUPPORTED' })
  assert.equal(starts, 0)
})
