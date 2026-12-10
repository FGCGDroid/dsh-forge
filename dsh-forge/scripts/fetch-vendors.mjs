/**
 * 从 GitHub 拉取两个产品仓库（不复制本机目录）。
 *
 * 这是本插件唯一的"外部来源"步骤：
 *   dsh-rea-workbench             ← github.com/FGCGDroid/rea-workbench
 *   dsh-craft-anything-mode       ← github.com/FGCGDroid/dsh-craft-anything-mode
 *
 * 只做 git clone/更新，不写任何其它目录，不改任何已有仓库。
 * 用法：node scripts/fetch-vendors.mjs [--update]
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const VENDOR = join(ROOT, 'vendor')

export const VENDORS = Object.freeze([
  {
    dir: 'rea-workbench',
    url: 'https://github.com/FGCGDroid/rea-workbench.git',
    packagePath: 'rea-workbench/package.json',
    expectName: 'dsh-rea-workbench',
  },
  {
    dir: 'dsh-craft-anything-mode',
    url: 'https://github.com/FGCGDroid/dsh-craft-anything-mode.git',
    packagePath: 'package.json',
    expectName: 'dsh-craft-anything-mode',
  },
])

const update = process.argv.includes('--update')

const run = (args, cwd) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true })

const results = []

for (const vendor of VENDORS) {
  const target = join(VENDOR, vendor.dir)

  if (!existsSync(target)) {
    console.log(`克隆 ${vendor.url} …`)
    const cloned = run(['clone', '--depth', '1', vendor.url, target], ROOT)
    if (cloned.status !== 0) {
      results.push({ dir: vendor.dir, ok: false, reason: (cloned.stderr ?? '').trim().split('\n')[0] || 'clone 失败' })
      continue
    }
  } else if (update) {
    console.log(`更新 ${vendor.dir} …`)
    const pulled = run(['pull', '--ff-only'], target)
    if (pulled.status !== 0) {
      results.push({ dir: vendor.dir, ok: false, reason: (pulled.stderr ?? '').trim().split('\n')[0] || 'pull 失败' })
      continue
    }
  }

  const pkgPath = join(target, vendor.packagePath)
  let name = null
  let version = null
  try {
    const { readFileSync } = await import('node:fs')
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
    name = pkg.name ?? null
    version = pkg.version ?? null
  } catch {
    results.push({ dir: vendor.dir, ok: false, reason: `读不到 ${vendor.packagePath}` })
    continue
  }

  const nameOk = name === vendor.expectName
  results.push({
    dir: vendor.dir,
    ok: nameOk,
    name,
    version,
    reason: nameOk ? undefined : `包名不符：期望 ${vendor.expectName}，实际 ${name}`,
  })
}

console.log('')
for (const item of results) {
  console.log(item.ok
    ? `  ✓ ${item.dir.padEnd(28)} ${item.name} v${item.version}`
    : `  ✗ ${item.dir.padEnd(28)} ${item.reason}`)
}

const failed = results.filter((item) => !item.ok)
console.log('')
if (failed.length > 0) {
  console.error(`✖ ${failed.length} 个产品仓库未就绪。本插件的预设仍可挂载，但对应能力不存在。`)
  process.exitCode = 1
} else {
  console.log('✓ 两个产品仓库就绪（内容来自 GitHub，未读取任何本机插件目录）')
  console.log('  下一步：pnpm install 后把本插件装进 profile，重启 DSH 选择「深锻·合集」')
}
