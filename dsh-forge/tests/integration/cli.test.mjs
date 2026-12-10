/**
 * CLI 行为测试（规格 §8.1 + §13.2）。
 *
 * 重点验证两件事：
 *   1. 真能做的命令返回 0
 *   2. **未实现的命令必须失败**（返回非零），不能假装执行成功
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { main } from '../../src/cli/index.mjs'

/** 捕获 stdout/stderr，避免测试输出噪音 */
function capture(argv) {
  const out = []
  const err = []
  const originalOut = process.stdout.write.bind(process.stdout)
  const originalErr = process.stderr.write.bind(process.stderr)
  process.stdout.write = (chunk) => { out.push(String(chunk)); return true }
  process.stderr.write = (chunk) => { err.push(String(chunk)); return true }
  try {
    const code = main(argv)
    return { code, stdout: out.join(''), stderr: err.join('') }
  } finally {
    process.stdout.write = originalOut
    process.stderr.write = originalErr
  }
}

test('forge --help 列出命令，并声明产品 CLI 不属于本插件', () => {
  const { code, stdout } = capture(['--help'])
  assert.equal(code, 0)
  assert.match(stdout, /doctor/)
  assert.match(stdout, /policy check/)
  assert.match(stdout, /dsh-rea-workbench/)
  assert.match(stdout, /dsh-craft-anything-mode/)
})

test('forge doctor 通过（适配器均为声明状态）', () => {
  const { code, stdout } = capture(['doctor'])
  assert.equal(code, 0, stdout)
  assert.match(stdout, /环境检查通过/)
  assert.match(stdout, /not-implemented/)
})

test('forge schema 打印枚举与 Schema 路径', () => {
  const { code, stdout } = capture(['schema'])
  assert.equal(code, 0)
  assert.match(stdout, /schema_version: 1\.0/)
  assert.match(stdout, /OBSERVED, DERIVED, INFERRED, UNKNOWN/)
  assert.match(stdout, /schemas/)
})

test('forge policy check：未登记动作 DENY 且退出码 1', () => {
  const { code, stdout } = capture(['policy', 'check', 'shell.exec'])
  assert.equal(code, 1)
  assert.match(stdout, /ACTION_NOT_REGISTERED/)
})

test('forge policy check：只读动作 ALLOW 且退出码 0', () => {
  const { code, stdout } = capture(['policy', 'check', 'evidence.read'])
  assert.equal(code, 0)
  assert.match(stdout, /"decision": "ALLOW"/)
})

test('forge policy check 缺参数 → 退出码 2 并给用法', () => {
  const { code, stderr } = capture(['policy', 'check'])
  assert.equal(code, 2)
  assert.match(stderr, /用法/)
})

test('forge adapter list：全部 not-implemented', () => {
  const { code, stdout } = capture(['adapter', 'list'])
  assert.equal(code, 0)
  for (const id of ['jadx', 'ghidra', 'adb', 'frida', 'playwright']) {
    assert.match(stdout, new RegExp(id))
  }
  assert.match(stdout, /没有任何适配器被标成已实现/)
})

test('rea / craft 子命令 → 明确未实现，退出码 2（不得假装成功）', () => {
  const rea = capture(['rea', 'analyze', 'x.apk'])
  assert.equal(rea.code, 2)
  assert.match(rea.stderr, /未实现/)
  assert.match(rea.stderr, /dsh-rea-workbench/)

  const craft = capture(['craft', 'build', '--spec', 'spec.json'])
  assert.equal(craft.code, 2)
  assert.match(craft.stderr, /dsh-craft-anything-mode/)
})

test('未知命令 → 退出码 2', () => {
  const { code, stderr } = capture(['nope'])
  assert.equal(code, 2)
  assert.match(stderr, /未知命令/)
})
