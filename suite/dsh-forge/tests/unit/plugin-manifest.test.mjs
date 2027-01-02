import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('插件清单固定已验证的 DSH 兼容范围与 Node 版本', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.name, 'dsh-forge')
  assert.equal(pkg.engines?.dsh, '^0.4.1-alpha.1', 'engines.dsh 必须固定为实测 DSH 范围')
  assert.match(pkg.engines?.node ?? '', /^>=22\.13\.0$/)
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
})
