import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
function testFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name === 'node_modules') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return testFiles(path)
    return entry.name.endsWith('.test.mjs') ? [path] : []
  })
}
const suites = [
  { name: 'Craft', args: ['--test', ...testFiles(join(root, '复刻模式/test'))] },
  { name: 'REA', args: ['--test', ...testFiles(join(root, 'rea逆向/test'))] },
  { name: 'Forge', args: ['--test', ...testFiles(join(root, 'dsh-forge/tests'))] },
]
function run(suite) {
  return new Promise(resolveResult => {
    const child = spawn(process.execPath, suite.args, { cwd: root, windowsHide: true })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    child.on('error', error => { output += String(error); resolveResult({ code: 1, output }) })
    child.on('close', code => resolveResult({ code: code ?? 1, output }))
  })
}
let failed = false
for (const suite of suites) {
  const result = await run(suite)
  const counts = Object.fromEntries([...result.output.matchAll(/(?:ℹ|#) (tests|pass|fail|skipped) (\d+)/g)].map(match => [match[1], Number(match[2])]))
  if (result.code === 0) console.log('✓ ' + suite.name + ' 共 ' + (counts.tests ?? '?') + ' 项，通过 ' + (counts.pass ?? '?') + '，跳过 ' + (counts.skipped ?? 0))
  else { failed = true; console.error('✗ ' + suite.name + ' exit ' + result.code + '\n' + result.output) }
}
if (failed) process.exitCode = 1
