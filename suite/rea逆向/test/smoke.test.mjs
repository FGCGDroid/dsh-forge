/**
 * REA Workbench 装载冒烟测试。
 *
 * 目的：在没有 DSH 运行时的环境里，用替身 ctx 真正执行一次 `apply()`，
 * 验证插件仍然能注册两条路由、一个模型工具和一个服务。
 *
 * 这补的是审计发现 E-08（两个子系统零测试）。
 * 它**不**替代端到端验证：真实装载仍需 DSH 重启后由界面确认。
 *
 * 运行：node --test --test-isolation=none test/smoke.test.mjs
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { apply, inject, name } from '../index.js'

/** 最小 Host ctx 替身：只实现本插件实际会碰到的成员 */
const makeHost = () => {
  const provided = new Map()
  const tools = new Map()
  const routes = new Map()
  const disposers = []

  const ctx = {
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    provide(key, value) {
      provided.set(key, value)
    },
    get() {
      // Cordis 对未注册服务返回 undefined；插件内部有 try/catch 兜底
      return undefined
    },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    webServer: {
      register(definition) {
        routes.set(definition.path, definition)
        return () => routes.delete(definition.path)
      },
    },
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => tools.delete(definition.name)
      },
      get() { return undefined },
      has() { return false },
      definitions() { return [] },
    },
  }

  return { ctx, provided, tools, routes, disposers }
}

test('插件元数据：名称与硬依赖声明', () => {
  assert.equal(name, 'rea-workbench')
  assert.deepEqual(inject, ['tools', 'webServer'], '缺少任一硬依赖都会让装载失败')
  assert.equal(typeof apply, 'function')
})

test('apply(): 注册 API 路由、上传路由、模型工具与服务', () => {
  const host = makeHost()
  apply(host.ctx)

  assert.deepEqual([...host.routes.keys()].sort(), ['/rea-workbench/api', '/rea-workbench/upload'])
  assert.equal(host.tools.has('rea_workbench'), true, '模型工具未注册')
  assert.equal(host.provided.has('reaWorkbench'), true, '预设解析技能目录依赖这个服务')
})

test('apply(): 上传路由的 handler 是可调用函数', () => {
  const host = makeHost()
  apply(host.ctx)
  const upload = host.routes.get('/rea-workbench/upload')
  assert.equal(typeof upload.handler, 'function')
  assert.equal(upload.kind, 'exact')
})

test('apply(): 注册可逆副作用（路由/工具/定时器都能被撤销）', () => {
  const host = makeHost()
  apply(host.ctx)

  assert.ok(host.disposers.length >= 4, `期望至少 4 个 disposer，实际 ${host.disposers.length}`)
  for (const dispose of host.disposers) {
    assert.doesNotThrow(() => dispose())
  }
})

test('reaWorkbench 服务暴露包路径，且技能目录指向本包', () => {
  const host = makeHost()
  apply(host.ctx)

  const service = host.provided.get('reaWorkbench')
  assert.equal(typeof service.paths.root, 'string')
  assert.ok(service.paths.skills.endsWith('skills'), '技能目录应指向包内 skills/')
  assert.equal(Object.isFrozen(service), true)
})

test('上传路由拒绝非 POST', async () => {
  const host = makeHost()
  apply(host.ctx)
  const { handler } = host.routes.get('/rea-workbench/upload')

  const res = {
    statusCode: null,
    headers: null,
    body: '',
    writeHead(status, headers) { this.statusCode = status; this.headers = headers },
    end(body) { this.body = body },
  }
  await handler({ method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } }, res)

  assert.equal(res.statusCode, 405)
  assert.match(res.body, /POST only/)
})

/** 构造一个只记录结果的假响应 */
const makeRes = () => ({
  statusCode: null,
  headers: null,
  body: '',
  writeHead(status, headers) { this.statusCode = status; this.headers = headers },
  end(body) { this.body = body },
})

test('上传路由拒绝明确的非回环来源（N-04 纵深防御）', async () => {
  const host = makeHost()
  apply(host.ctx)
  const { handler } = host.routes.get('/rea-workbench/upload')

  const res = makeRes()
  await handler({
    method: 'POST',
    headers: { host: '127.0.0.1:52100', origin: 'http://127.0.0.1:52100' },
    socket: { remoteAddress: '10.0.0.5' },
  }, res)

  assert.equal(res.statusCode, 403, '非回环来源必须被拒绝，即使 Origin 与 Host 一致')
  assert.match(res.body, /cross-origin/)
})

test('上传路由拒绝 Origin 与 Host 不一致的请求', async () => {
  const host = makeHost()
  apply(host.ctx)
  const { handler } = host.routes.get('/rea-workbench/upload')

  const res = makeRes()
  await handler({
    method: 'POST',
    headers: { host: '127.0.0.1:52100', origin: 'http://evil.example' },
    socket: { remoteAddress: '127.0.0.1' },
  }, res)

  assert.equal(res.statusCode, 403)
})

test('上传路由在超过单次上限时返回 413（不再提示 4 GiB）', async () => {
  const host = makeHost()
  apply(host.ctx)
  const { handler } = host.routes.get('/rea-workbench/upload')

  const res = makeRes()
  await handler({
    method: 'POST',
    headers: { host: '127.0.0.1:52100', origin: 'http://127.0.0.1:52100', 'content-length': String(600 * 1024 * 1024) },
    socket: { remoteAddress: '127.0.0.1' },
  }, res)

  assert.equal(res.statusCode, 413)
  assert.match(res.body, /512 MiB/)
})
