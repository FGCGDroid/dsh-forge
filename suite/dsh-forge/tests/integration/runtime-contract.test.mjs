import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

import { ForgeStore } from '../../src/core/durable-store.js'
import { AdapterRegistry, runReadyTasks } from '../../src/orchestration/runtime.js'
import { validateArtifactContract } from '../../src/core/artifact-contract.js'
import { ResourceScheduler, WorkspaceWriteLocks } from '../../src/security/resources.js'

const authorize = () => true
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const sha256 = (value) => createHash('sha256').update(value).digest('hex')

test('Adapter JSON Schema 执行面：输入不合规不执行，输出不合规不验证', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('schema-surface')
    store.addTasks(project, [{ id: 'input', title: 'input' }, { id: 'output', title: 'output' }])
    let executed = 0, verified = 0
    const registry = new AdapterRegistry()
    registry.register('strict-input', {
      inputSchema: {
        type: 'object', required: ['stage'], properties: { stage: { const: 'build' } },
      },
      async execute() { executed += 1; return { ok: true } },
      verify: () => { verified += 1; return true },
    })
    registry.register('strict-output', {
      outputSchema: {
        type: 'object', required: ['ok'], properties: { ok: { const: true } }, additionalProperties: false,
      },
      async execute() { executed += 1; return { ok: false } },
      verify: () => { verified += 1; return true },
    })
    const results = await runReadyTasks({
      store, project, registry, authorize, concurrency: 1, timeoutMs: 5000,
      selectAdapter: (task) => task.id === 'input' ? 'strict-input' : 'strict-output',
      prepareTask: async (task) => ({
        ...task, stage: task.id === 'input' ? 'review' : 'build', planRevision: 1,
      }),
    })
    assert.deepEqual(results.map((item) => [item.id, item.state]), [['input', 'failed'], ['output', 'failed']])
    assert.ok(results.every((item) => item.errorClass === 'validation'))
    assert.equal(executed, 1, '输入 Schema 失败时不得调用 execute')
    assert.equal(verified, 0, '输出 Schema 失败时不得调用 verify')
    assert.equal(store.getTaskState(project, 'input').lastErrorClass, 'validation')
    assert.equal(store.getTaskState(project, 'output').lastErrorClass, 'validation')
  } finally {
    store.close()
  }
})

test('跨引擎 Artifact Contract：任务输出封装生产器/输入证据/构建合同/输出摘要与可校验 digest', async () => {
  const store = new ForgeStore(':memory:')
  try {
    const project = store.createProject('contract')
    store.addTasks(project, [{ id: 'a', title: 'a' }], { workflowId: 'wf-contract', correlationId: 'corr-1' })
    const registry = new AdapterRegistry()
    registry.register('adapter-craft-test', {
      async execute() { return { ok: true, text: 'built settings page', nested: { n: 1 } } },
      verify: () => true,
    })
    const specRef = { sha256: 'a'.repeat(64) }
    const buildContractHash = 'b'.repeat(64)
    const results = await runReadyTasks({
      store, project, registry, authorize, concurrency: 1, timeoutMs: 5000,
      selectAdapter: () => 'adapter-craft-test',
      prepareTask: async (task) => ({
        ...task, stage: 'build', role: 'developer', workflowId: 'wf-contract', planRevision: 2,
        evidenceBindingDigest: 'c'.repeat(64), evidenceIds: ['ev-1', 'ev-2'], specRef,
        buildContractHash, buildContract: { mode: 'clean-room', allowed_evidence_ids: ['ev-1'] },
      }),
    })
    assert.equal(results[0].state, 'succeeded')
    const artifact = store.getArtifact(project, results[0].hash)
    const envelope = JSON.parse(artifact.content.toString('utf8'))
    assert.equal(envelope.kind, 'forge.task.output')
    const contract = envelope.artifact_contract
    assert.equal(contract.kind, 'forge.artifact.contract')
    assert.deepEqual(validateArtifactContract(contract), { ok: true, errors: [] })
    assert.equal(contract.producer.engine, 'craft')
    assert.equal(contract.producer.stage, 'build')
    assert.equal(contract.producer.adapter, 'adapter-craft-test')
    assert.equal(contract.subject.workflow_id, 'wf-contract')
    assert.equal(contract.subject.plan_revision, 2)
    assert.equal(contract.subject.correlation_id, 'corr-1')
    assert.equal(contract.inputs.evidence_binding_digest, 'c'.repeat(64))
    assert.deepEqual(contract.inputs.evidence_ids, ['ev-1', 'ev-2'])
    assert.deepEqual(contract.inputs.spec_ref, specRef)
    assert.equal(contract.inputs.build_contract_hash, buildContractHash)
    assert.equal(contract.craft.build_contract_hash, buildContractHash)
    assert.equal(contract.craft.build_contract.mode, 'clean-room')
    assert.equal(contract.output.hash, sha256(JSON.stringify(envelope.output)))
    assert.equal(contract.output.size, Buffer.byteLength(JSON.stringify(envelope.output)))
    assert.equal(envelope.inputs.evidenceIds.length, 2)
    assert.equal(store.getTaskState(project, 'a').artifactContractDigest, contract.digest)
    const tampered = { ...contract, subject: { ...contract.subject, task_id: 'other' } }
    assert.equal(validateArtifactContract(tampered).ok, false)
  } finally {
    store.close()
  }
})

test('运行时资源额度与工作区写锁：只读阶段受项目并发额度约束，写在同项目内串行', async () => {
  const store = new ForgeStore(':memory:')
  try {
    for (const mode of ['quota', 'write-lock']) {
      const project = store.createProject(mode)
      store.addTasks(project, [{ id: `${mode}-a`, title: 'a' }, { id: `${mode}-b`, title: 'b' }])
      let active = 0, maxActive = 0
      const registry = new AdapterRegistry()
      registry.register('probe', {
        async execute() {
          active++; maxActive = Math.max(maxActive, active)
          await delay(20)
          active--
          return { ok: true }
        },
        verify: () => true,
      })
      const scheduler = new ResourceScheduler({
        maxConcurrent: 4, maxPerProject: mode === 'quota' ? 1 : 2,
      })
      const workspaceLocks = new WorkspaceWriteLocks()
      const results = await runReadyTasks({
        store, project, registry, authorize, concurrency: 2, timeoutMs: 5000,
        selectAdapter: () => 'probe',
        prepareTask: async (task) => ({
          ...task, stage: mode === 'quota' ? 'research' : 'build', planRevision: 1,
        }),
        scheduler,
        workspaceLocks,
      })
      assert.ok(results.every((item) => item.state === 'succeeded'), JSON.stringify(results))
      assert.equal(maxActive, 1, mode === 'quota' ? '项目并发额度必须生效' : '同项目 build 写锁必须串行')
      assert.equal(scheduler.snapshot().active, 0)
      assert.deepEqual(workspaceLocks.snapshot(), { locked: [], waiting: 0 })
    }
  } finally {
    store.close()
  }
})
