import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const suite = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const packages = [
  { dir: 'rea逆向', name: '@local/rea-workbench' },
  { dir: '复刻模式', name: 'dsh-craft-anything-mode' },
  { dir: 'dsh-forge', name: 'dsh-forge' },
]
const errors = []
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (['node_modules', '.git', 'test', 'tests', 'docs', 'skills', 'dist'].includes(entry.name)) return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.(?:m?js|cjs)$/.test(entry.name) ? [path] : []
  })
}
for (const { dir, name } of packages) {
  const base = join(root, dir)
  const manifest = join(base, 'package.json')
  if (!existsSync(manifest)) { errors.push(dir + ' 缺 package.json'); continue }
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  if (pkg.name !== name) errors.push(dir + ' 包名不符')
  if (!existsSync(join(base, pkg.dsh?.bundle?.patch ?? 'missing-patch'))) errors.push(dir + ' 缺 bundle patch')
  for (const target of Object.values(pkg.exports ?? {})) {
    if (typeof target === 'string' && !target.includes('*') && !existsSync(join(base, target))) {
      errors.push(dir + ' 导出不存在 ' + target)
    }
  }
  if (!suite.dependencies?.[name]?.startsWith('file:')) errors.push(dir + ' 缺合集本地依赖')
  for (const file of sources(base)) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/(?:from|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]/g)) {
      const spec = match[1]
      if (/^\.\.\/(?:rea逆向|复刻模式|dsh-forge)(?:\/|$)/.test(spec)) errors.push(file + ' 跨包相对引用 ' + spec)
    }
  }
}
if (errors.length) {
  for (const error of errors) console.error('✗ ' + error)
  process.exitCode = 1
} else console.log('✓ 三个包的入口、导出、预设文件与合集依赖就绪')
