/**
 * CLI 入口判断的回归测试。
 *
 * 锁住 1.0.2 的真实缺陷：DSH 用 junction 把包链进 profile，
 * 此时 `process.argv[1]` 是链接路径、`import.meta.url` 是真实路径，
 * 用 `resolve` 比较会不相等 → CLI 静默什么都不做。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { isDirectInvocation } from '../../src/cli/index.mjs'

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CLI = join(PKG_ROOT, 'src', 'cli', 'index.mjs')

test('直接执行真实路径 → true', () => {
  assert.equal(isDirectInvocation(CLI, pathToFileURL(CLI).href), true)
})

test('被 import（argv[1] 是别的文件）→ false', () => {
  assert.equal(isDirectInvocation(join(PKG_ROOT, 'index.js'), pathToFileURL(CLI).href), false)
})

test('argv[1] 为空 → false，不抛错', () => {
  assert.equal(isDirectInvocation('', pathToFileURL(CLI).href), false)
  assert.equal(isDirectInvocation(undefined, pathToFileURL(CLI).href), false)
})

test('经 junction/symlink 调用 → 仍判定为直接执行（本测试的核心）', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'forge-junction-'))
  const linkDir = join(temp, 'linked-pkg')

  try {
    try {
      symlinkSync(PKG_ROOT, linkDir, 'junction')
    } catch {
      t.skip('当前环境无法创建 junction/symlink，本用例未验证（不冒充通过）')
      return
    }

    const viaLink = join(linkDir, 'src', 'cli', 'index.mjs')
    assert.equal(
      isDirectInvocation(viaLink, pathToFileURL(CLI).href),
      true,
      '经 junction 调用必须仍被认作直接执行，否则 CLI 会静默退出',
    )
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})
