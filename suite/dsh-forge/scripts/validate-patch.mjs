/**
 * 校验 cordis.patch.yml 能被解析，并检查预设结构。
 *
 * 优先使用开发依赖 js-yaml，也支持 DSH profile 中的安装。
 * 解析不到就**如实报错**，不做"看起来通过"的兜底。
 *
 * 用法：node scripts/validate-patch.mjs
 */

import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PATCH = join(ROOT, 'cordis.patch.yml')

/** DSH 的 !!js 标签：值与不抛错由宿主保证，这里只需解析出结构 */
function jsTag(yaml) {
  return new yaml.Type('tag:yaml.org,2002:js', {
    kind: 'scalar',
    resolve: (value) => (typeof value === 'string' ? `[js]${value}` : value),
  })
}

function loadYaml() {
  const candidates = [
    import.meta.url,
    process.env.DSH_PROFILE_PACKAGE,
    join(homedir(), '.dsh/profiles/desktop/package.json'),
  ].filter(Boolean)
  for (const base of candidates) {
    try {
      const require = createRequire(base)
      return require('js-yaml')
    } catch {
      // 换下一个
    }
  }
  return null
}

const yaml = loadYaml()
const text = readFileSync(PATCH, 'utf8')

if (yaml === null) {
  console.error('✖ 找不到 js-yaml（在 DSH profile 的 node_modules 里也没找到）')
  console.error('  无法解析 cordis.patch.yml；不做"假通过"。')
  process.exit(1)
}

let doc
try {
  doc = yaml.load(text, { schema: yaml.DEFAULT_SCHEMA.extend([jsTag(yaml)]) })
} catch (error) {
  console.error(`✖ YAML 解析失败：${error.message}`)
  process.exit(1)
}

const errors = []
const notes = []

if (!Array.isArray(doc)) {
  errors.push('patch 根节点必须是数组')
} else {
  const inserts = doc.filter((row) => row !== null && typeof row === 'object' && row.insert !== undefined)
  if (inserts.length !== 1) errors.push(`应当只有 1 个 insert 行，实际 ${inserts.length}`)
  else {
    const rows = Array.isArray(inserts[0].insert) ? inserts[0].insert : [inserts[0].insert]
    // 必须有主预设行与挂载本包 Host 插件的行；只读预设行可选。
    // 只插预设 = 预设能显示但工具注册不上（1.0.0/1.0.1 的真实缺陷）。
    if (rows.length !== 2 && rows.length !== 3) {
      errors.push(`insert 应当有 2 或 3 行（主预设 + 可选只读预设 + 本包 Host 插件），实际 ${rows.length}`)
    }

    const hostRow = rows.find((row) => row?.id === 'dsh-forge-host')
    if (hostRow === undefined) errors.push('缺少 dsh-forge-host 行：本包 Host 插件不会被挂载，forge 工具注册不上')
    else if (hostRow.name !== 'dsh-forge') errors.push(`dsh-forge-host 行的 name 应为 dsh-forge，实际 ${JSON.stringify(hostRow.name)}`)

    const preset = rows.find((row) => row?.id === 'preset-forge')
    if (preset?.id !== 'preset-forge') errors.push(`预设行 id 应为 preset-forge，实际 ${JSON.stringify(preset?.id)}`)
    if (preset?.name !== '@deepseek-ai/dsh-agent-preset') errors.push(`预设行 name 不对：${JSON.stringify(preset?.name)}`)

    const config = preset?.config ?? {}
    if (config.id !== 'forge') errors.push(`预设 id 应为 forge，实际 ${JSON.stringify(config.id)}`)
    if (typeof config.name !== 'string' || config.name.trim() === '') errors.push('预设缺 name')
    if (!Number.isInteger(config.order)) errors.push('预设缺 order（必须是整数）')
    if (!Array.isArray(config.plugins)) errors.push('预设缺 plugins 数组')

    const readonly = rows.find((row) => row?.id === 'preset-forge-readonly')
    if (readonly !== undefined) {
      if (readonly.name !== '@deepseek-ai/dsh-agent-preset') errors.push('只读预设行 name 不对')
      const roConfig = readonly.config ?? {}
      if (roConfig.id !== 'forge-readonly') errors.push(`只读预设 id 应为 forge-readonly，实际 ${JSON.stringify(roConfig.id)}`)
      if (!Array.isArray(roConfig.plugins)) errors.push('只读预设缺 plugins 数组')
      const forbidden = (roConfig.plugins ?? []).filter((row) => /tool-(bash|pwsh|web)|fs-write|sandbox/.test(String(row?.name ?? '')) ||
        /tool-(bash|pwsh|web)/.test(String(row?.id ?? '')))
      if (forbidden.length > 0) errors.push('只读预设不得包含命令执行、文件写入或网络工具')
      const fsRow = (roConfig.plugins ?? []).find((row) => row?.name === '@deepseek-ai/dsh-tool-fs')
      if (fsRow?.config?.read !== true || fsRow?.config?.write !== false || fsRow?.config?.edit !== false ||
          fsRow?.config?.applyPatch !== false) {
        errors.push('只读预设的 tool-fs 必须只读（read=true, write/edit/applyPatch=false）')
      }
    }

    const pluginRows = Array.isArray(config.plugins) ? config.plugins : []
    notes.push(`预设行数：${pluginRows.length}`)

    // 行 id 不得重复（重复会让 patch 覆盖而不是并存）
    const ids = pluginRows.map((row) => row?.id).filter((id) => typeof id === 'string')
    const duplicated = ids.filter((id, index) => ids.indexOf(id) !== index)
    if (duplicated.length > 0) errors.push(`行 id 重复：${[...new Set(duplicated)].join(', ')}`)

    // 技能目录：三份，且都用 !!js 解析
    const skillRow = pluginRows.find((row) => row?.id === 'skill-filesystem')
    if (skillRow === undefined) errors.push('缺少 skill-filesystem 行')
    else {
      const dirs = skillRow.config?.customSkillDirs
      if (!Array.isArray(dirs) || dirs.length !== 3) errors.push(`customSkillDirs 应有 3 项，实际 ${Array.isArray(dirs) ? dirs.length : 0}`)
      else {
        // js-yaml 会把 !!js 这类的未知标签解析成普通字符串，所以这里看**原始文本**：
        // 三个条目都必须写成 !!js 表达式，不能是硬编码路径。
        const raw = text.split(/\r?\n/).filter((line) => line.includes('!!js')).length
        if (raw < 3) errors.push(`customSkillDirs 只有 ${raw} 处 !!js 表达式（应为 3 处）`)
        const notString = dirs.filter((dir) => typeof dir !== 'string' || dir.trim() === '')
        if (notString.length > 0) errors.push('customSkillDirs 有空值')
      }
    }

    // fs-search 的 sampleOverCapGlobResults 必填无默认
    const fsSearch = pluginRows.find((row) => row?.id === 'tool-fs-search')
    if (fsSearch !== undefined && fsSearch.config?.sampleOverCapGlobResults === undefined) {
      errors.push('tool-fs-search 缺 sampleOverCapGlobResults（必填、无默认）')
    }

    // 不得把两个产品的行复制进来（本插件只引用包名）
    const foreign = pluginRows.filter((row) => typeof row?.name === 'string' && /dsh-rea-workbench|dsh-craft-anything-mode/.test(row.name))
    if (foreign.length > 0) errors.push(`预设里不该有产品行（应由产品自己的 patch 插入）：${foreign.map((row) => row.id).join(', ')}`)
    else notes.push('未复制两个产品的行（符合"不复制代码"的承诺）')
  }
}

if (errors.length > 0) {
  console.error(`✖ ${errors.length} 个问题：`)
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}

console.log('✓ cordis.patch.yml 结构正确')
for (const note of notes) console.log(`  · ${note}`)
