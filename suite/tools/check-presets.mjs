import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
let yaml
for (const anchor of [import.meta.url, process.env.DSH_PROFILE_PACKAGE, join(homedir(), '.dsh/profiles/desktop/package.json')].filter(Boolean)) {
  try { yaml = createRequire(anchor)('js-yaml'); break } catch {}
}
if (!yaml) throw new Error('缺少 js-yaml，请先安装合集开发依赖')
const js = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: value => '[js]' + value })
const expected = {
  'rea逆向': ['rea-reverse', 'rea-reverse-worker'],
  '复刻模式': ['craft'],
  'dsh-forge': ['forge', 'forge-readonly'],
}
const seen = new Set()
const errors = []
for (const [dir, ids] of Object.entries(expected)) {
  const doc = yaml.load(readFileSync(join(root, dir, 'cordis.patch.yml'), 'utf8'), { schema: yaml.DEFAULT_SCHEMA.extend([js]) })
  const rows = doc.flatMap(block => block.insert ?? [])
  for (const id of ids) {
    const matching = rows.filter(row => row.name === '@deepseek-ai/dsh-agent-preset' && row.config?.id === id)
    if (matching.length !== 1 || !Array.isArray(matching[0]?.config?.plugins)) errors.push(dir + ' 预设无效 ' + id)
    if (seen.has(id)) errors.push('预设重复 ' + id)
    seen.add(id)
  }
  if (dir === 'dsh-forge' && !rows.some(row => row.id === 'dsh-forge-host' && row.name === 'dsh-forge')) {
    errors.push('Forge 缺 Host 挂载')
  }
}
if (errors.length) {
  for (const error of errors) console.error('✗ ' + error)
  process.exitCode = 1
} else console.log('✓ REA、Craft、Forge 预设及 Forge Host 挂载声明有效')
