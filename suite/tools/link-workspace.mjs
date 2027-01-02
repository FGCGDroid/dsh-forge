import { mkdir, lstat, readlink, symlink, unlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const LINKS = Object.freeze({
  '@local/rea-workbench': 'rea逆向',
  'dsh-craft-anything-mode': '复刻模式',
  'dsh-forge': 'dsh-forge',
})
const check = process.argv.includes('--check')
const clean = process.argv.includes('--clean')
let failed = false
for (const [name, dir] of Object.entries(LINKS)) {
  const target = join(root, dir)
  const link = join(root, 'node_modules', ...name.split('/'))
  let info
  try { info = await lstat(link) } catch (error) { if (error.code !== 'ENOENT') throw error }
  const matches = info?.isSymbolicLink() && resolve(dirname(link), await readlink(link)) === target
  if (clean) {
    if (matches) await unlink(link)
    else if (info) { failed = true; console.error('保留非本脚本链接 ' + name) }
  } else if (matches) {
    console.log('✓ ' + name)
  } else if (info || check) {
    failed = true
    console.error('链接缺失或目标不符 ' + name)
  } else {
    try {
      await mkdir(dirname(link), { recursive: true })
      await symlink(target, link, process.platform === 'win32' ? 'junction' : 'dir')
      console.log('已链接 ' + name)
    } catch (error) { failed = true; console.error(name + ' ' + error.message) }
  }
}
if (failed) process.exitCode = 1
