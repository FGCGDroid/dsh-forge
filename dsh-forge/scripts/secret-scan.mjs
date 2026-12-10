/**
 * Secret scan（自查，替代专用工具；对应 §11.3 供应链安全与 §10.3 门禁第 4 条）。
 *
 * 扫本仓库源码与文档里的常见密钥形态。**它是自查，不是安全审计**：
 * 正则必然漏报，不能替代专职工具。
 *
 * 用法：node scripts/secret-scan.mjs
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const SKIP_DIRS = new Set(['node_modules', '.git', 'vendor', 'dist', 'coverage'])
const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.md', '.txt', '.svg', '.ts'])

const PATTERNS = [
  { name: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'openai-key', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'private-key-block', re: /-----BEGIN (RSA|OPENSSH|EC|PGP) PRIVATE KEY-----/ },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'generic-assignment', re: /\b(api[_-]?key|secret|password|token)\s*[:=]\s*['"][A-Za-z0-9_\-]{24,}['"]/i },
]

/** 明确允许的占位/示例值（避免把文档里的示例当成泄漏） */
const ALLOWLIST = [
  'sk-abcdefghijklmnopqrstuvwxyz0123',
  'ghp_abcdefghijklmnopqrstuvwxyz0123',
  'ghp_zzzzzzzzzzzzzzzzzzzzzzzz',
  'AKIAIOSFODNN7EXAMPLE',
  'sk-aaaaaaaaaaaaaaaaaaaaaaaa',
]

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, files)
    else if (TEXT_EXT.has(extname(entry))) files.push(full)
  }
  return files
}

const findings = []
for (const file of walk(ROOT)) {
  const rel = file.replace(`${ROOT}${process.platform === 'win32' ? '\\' : '/'}`, '')
  // 本脚本自身含正则字面量，跳过
  if (rel === join('scripts', 'secret-scan.mjs')) continue

  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  lines.forEach((line, index) => {
    if (ALLOWLIST.some((allowed) => line.includes(allowed))) return
    for (const { name, re } of PATTERNS) {
      if (re.test(line)) {
        findings.push({ file: rel, line: index + 1, kind: name })
        break
      }
    }
  })
}

if (findings.length === 0) {
  console.log('✓ 未发现疑似密钥（自查，非安全审计；正则必然漏报）')
  process.exit(0)
}

console.error(`✖ 发现 ${findings.length} 处疑似密钥：`)
for (const finding of findings) {
  console.error(`  ${finding.file}:${finding.line}  ${finding.kind}`)
}
console.error('')
console.error('如果是真实凭据：立即吊销、从历史中清除、重新签发。')
console.error('如果是示例值：加入本脚本的 ALLOWLIST 并说明用途。')
process.exit(1)
