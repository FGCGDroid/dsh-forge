/**
 * 把真实 stdout 渲染成逐行回放的动画 SVG（README 用）。
 *
 * 输入：docs/demo/run-demo.log（`node examples/run-demo.mjs` 的真实输出，已去 ANSI）
 * 输出：docs/demo/demo.svg（无脚本、无外部资源、可被 GitHub 直接渲染）
 *
 * 为什么用 SVG 而不是 GIF/MP4：
 *   本机没有录屏与编码工具（ffmpeg / asciinema 均未安装），
 *   而 SVG 能做到"内容 100% 来自真实输出"且体积小、可复现。
 *   它不是屏录，所以图注写明"真实 stdout 回放"。
 *
 * 用法：node scripts/render-demo-svg.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// 演示素材放在**仓库根**的 docs/demo/（README 在仓库根，链接也指那里）
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const LOG = join(REPO, 'docs', 'demo', 'run-demo.log')
const OUT = join(REPO, 'docs', 'demo', 'demo.svg')

const WIDTH = 880
const LINE_HEIGHT = 19
const PAD_X = 18
const HEADER = 34
const FONT_SIZE = 12
const MAX_CHARS = 116   // 12px 等宽字 ≈7.2px/字符，112 字符 ≈806px，留出内边距

const escapeXml = (text) => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

/** 按内容上色：小节标题、成功、失败、JSON 键、提示 */
function colorOf(line) {
  const trimmed = line.trim()
  if (trimmed.startsWith('===')) return '#58a6ff'
  if (trimmed.startsWith('✓')) return '#3fb950'
  if (trimmed.includes('✗') || trimmed.includes('必须')) return '#f85149'
  if (trimmed.startsWith('"') || trimmed.startsWith('}') || trimmed.startsWith('{')) return '#a5d6ff'
  if (trimmed.startsWith('$') || trimmed.startsWith('>')) return '#7ee787'
  if (trimmed === '') return '#484f58'
  return '#c9d1d9'
}

const raw = readFileSync(LOG, 'utf8')
const lines = raw.split(/\r?\n/)
// 去掉末尾空行，避免图里出现一屏空白
while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()

const clipped = lines.map((line) => (line.length > MAX_CHARS ? `${line.slice(0, MAX_CHARS - 1)}…` : line))
const height = HEADER + clipped.length * LINE_HEIGHT + 14

// 每个字符 0.15 秒出现；总时长 = 出场时间 + 3 秒停留
const STEP = 0.15
const cycle = Math.max(6, clipped.length * STEP + 3).toFixed(2)

const keyframes = clipped.map((_, index) => {
  const start = ((index * STEP) / Number(cycle)) * 100
  const full = Math.min(start + 1.2, 94)
  return `@keyframes reveal-${index}{0%,${start.toFixed(2)}%{opacity:0}${full.toFixed(2)}%{opacity:1}95%{opacity:1}100%{opacity:0}}`
}).join('\n')

const rows = clipped.map((line, index) => {
  const y = HEADER + (index + 1) * LINE_HEIGHT - 5
  const color = colorOf(line)
  const content = escapeXml(line === '' ? ' ' : line)
  return `  <text class="l${index}" xml:space="preserve" x="${PAD_X}" y="${y}" fill="${color}">${content}</text>`
}).join('\n')

const lineStyles = clipped.map((_, index) =>
  `  .l${index}{animation:reveal-${index} ${cycle}s steps(1,end) infinite}`).join('\n')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="深锻 dsh-forge 契约演示：真实运行输出逐行回放">
  <title>深锻 · dsh-forge —— node examples/run-demo.mjs 的真实输出</title>
  <style>
    text{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:${FONT_SIZE}px;white-space:pre}
    .title{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;font-size:12px;fill:#8b949e}
${keyframes}
${lineStyles}
  </style>
  <rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="10" fill="#0d1117" stroke="#30363d"/>
  <path d="M0.5 10a10 10 0 0 1 10-10h${WIDTH - 21}a10 10 0 0 1 10 10v${HEADER - 10}H0.5z" fill="#161b22"/>
  <circle cx="20" cy="17" r="5" fill="#ff5f56"/>
  <circle cx="38" cy="17" r="5" fill="#ffbd2e"/>
  <circle cx="56" cy="17" r="5" fill="#27c93f"/>
  <text class="title" x="${WIDTH / 2}" y="21" text-anchor="middle">node examples/run-demo.mjs</text>
${rows}
  <rect class="cursor" x="${PAD_X}" y="${height - 18}" width="7" height="12" fill="#58a6ff" opacity="0.9">
    <animate attributeName="opacity" values="0.9;0.15;0.9" dur="1.1s" repeatCount="indefinite"/>
  </rect>
</svg>
`

writeFileSync(OUT, svg, 'utf8')
console.log(`✓ ${OUT}`)
console.log(`  ${clipped.length} 行 / 周期 ${cycle}s / ${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB`)
