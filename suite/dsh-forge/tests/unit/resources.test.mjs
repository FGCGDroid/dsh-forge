import test from 'node:test'
import assert from 'node:assert/strict'
import { ResourceScheduler, WorkspaceWriteLocks } from '../../src/security/resources.js'

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

test('ResourceScheduler 执行全局与项目并发额度并保持等待队列', async () => {
  const scheduler = new ResourceScheduler({ maxConcurrent: 2, maxPerProject: 1 })
  const one = await scheduler.acquire('p1')
  assert.equal(scheduler.snapshot().active, 1)
  const two = await scheduler.acquire('p2')
  assert.deepEqual(scheduler.snapshot().activeByProject, { p1: 1, p2: 1 })
  let third
  const waiting = scheduler.acquire('p1').then((lease) => { third = lease; return lease })
  await tick()
  assert.equal(scheduler.snapshot().waiting, 1)
  assert.equal(third, undefined, '项目额度满时必须等待')
  one.release()
  await waiting
  assert.equal(scheduler.snapshot().activeByProject.p1, 1)
  assert.deepEqual(scheduler.snapshot().waitingByProject, {})
  one.release()
  third.release()
  two.release()
  assert.deepEqual(scheduler.snapshot().activeByProject, {})
  assert.equal(scheduler.snapshot().active, 0)
})

test('ResourceScheduler 等待可被取消；取消不会占用额度', async () => {
  const scheduler = new ResourceScheduler({ maxConcurrent: 1, maxPerProject: 1 })
  const lease = await scheduler.acquire('p')
  const controller = new AbortController()
  const pending = scheduler.acquire('p', { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, /aborted/)
  assert.equal(scheduler.snapshot().waiting, 0)
  lease.release()
  assert.equal(scheduler.snapshot().active, 0)
})

test('WorkspaceWriteLocks 按项目串行、FIFO 释放并可取消等待者', async () => {
  const locks = new WorkspaceWriteLocks()
  const first = await locks.acquire('project-a')
  assert.deepEqual(locks.snapshot(), { locked: ['project-a'], waiting: 0 })
  const order = []
  const secondPending = locks.acquire('project-a').then((lease) => { order.push('second'); return lease })
  const thirdPending = locks.acquire('project-a').then((lease) => { order.push('third'); return lease })
  const other = await locks.acquire('project-b')
  let third
  thirdPending.then((lease) => { third = lease })
  await tick()
  assert.deepEqual(locks.snapshot(), { locked: ['project-a', 'project-b'], waiting: 2 })
  first.release()
  const second = await secondPending
  await tick()
  assert.deepEqual(order, ['second'])
  assert.equal(locks.snapshot().waiting, 1)
  second.release()
  await thirdPending
  assert.deepEqual(order, ['second', 'third'])
  third.release()
  other.release()
  assert.deepEqual(locks.snapshot(), { locked: [], waiting: 0 })

  const held = await locks.acquire('project-c')
  const controller = new AbortController()
  const aborted = locks.acquire('project-c', { signal: controller.signal })
  controller.abort()
  await assert.rejects(aborted, /aborted/)
  assert.deepEqual(locks.snapshot(), { locked: ['project-c'], waiting: 0 })
  held.release()
  assert.deepEqual(locks.snapshot(), { locked: [], waiting: 0 })
})
