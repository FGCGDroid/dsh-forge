/**
 * REA 逆向分析工作台 — Host 半侧
 *
 * 一个自包含的 REA 前端桥：
 *   · 浏览器通过同源 POST /rea-workbench/api 调用；
 *   · 所有逆向动作转发给已连接 REA MCP 服务的 `mcp__rea__*` 工具；
 *   · 同一套操作同时注册为模型工具 `rea_workbench`，界面与智能体共享结果语义；
 *   · 服务端负责分页、缓存、超时、错误归一化和 Markdown 报告生成。
 *
 * 刻意不 import 任何 @deepseek-ai/* 包：bundle 以目录链接安装时，
 * 插件模块位于工作区，Node 的 ESM 解析不到 profile 的 node_modules。
 */
import { createWriteStream, existsSync, readdirSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir, readFile, readdir, rm, stat as fsStat, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, delimiter, dirname, extname, isAbsolute, join, resolve as resolvePath } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

/** Cordis 插件名。 */
export const name = 'rea-workbench'

/** 硬依赖：REA 工具在 ctx.tools 中，浏览器载体是 webServer。 */
export const inject = ['tools', 'webServer']

const API_PATH = '/rea-workbench/api'
const UPLOAD_PATH = '/rea-workbench/upload'
const MAX_BODY_BYTES = 2 * 1024 * 1024
/**
 * 单次上传上限。原为 4 GiB —— 那意味着**一个请求**就能写满系统临时盘，
 * 影响的是整台机器而不只是本应用（审计发现 N-01）。收紧到 512 MiB。
 */
const MAX_UPLOAD_BYTES = 512 * 1024 * 1024
/** 累计配额：上传目录总量上限，超出则拒绝并提示清理（N-01） */
const MAX_TOTAL_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
/** 并发上传上限，防止并行写盘把磁盘打满（N-01） */
const MAX_CONCURRENT_UPLOADS = 2
const UPLOAD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000
/** 清理间隔。原来只在插件装载时跑一次，长驻进程里 7 天过期实际不会触发（N-03） */
const UPLOAD_PRUNE_INTERVAL_MS = 30 * 60 * 1000
const DEFAULT_LIMIT = 100
const MAX_TEXT = 240_000
const CALL_TIMEOUT_MS = 65_000

const FORMATS = new Set([
  'auto', 'pe', 'elf', 'mach-o', 'mach-o-universal', 'dos-mz', 'dos-com',
  'raw-binary', 'zip', 'ipa', 'apk', 'asar', 'dmg', 'pkg', 'javascript',
  'source-map', 'plist', 'directory', 'file', 'unknown',
])

const TOOL_PREFIX = 'mcp__rea__'

/** 容器类目标：交给 inspect_artifact / Android 工具，而不是原生反编译器。 */
const CONTAINER_FORMATS = new Set(['zip', 'apk', 'ipa', 'dmg', 'pkg', 'asar'])
const NATIVE_ONLY_OPS = new Set(['procedures', 'strings', 'segments', 'names', 'bytes', 'search_bytes', 'function', 'function_detail', 'xrefs', 'call_graph'])
/** 这些操作的 Evidence 可以再用 inspect_analysis_view 展开；inspect_analysis_view 自身不行。 */
const EVIDENCE_VIEW_PARENTS = new Set([
  'inspect_artifact',
  'inspect_binary_layout',
  'analyze_javascript_application',
  'analyze_function',
  'inspect_wasm_artifact',
  'inspect_macho',
  'decode_interface_builder',
  'inspect_evm_interface',
  'inspect_managed_artifact',
  'inspect_managed_members',
  'inspect_android_package',
  'inspect_dart_aot',
  'inspect_web_network_capture',
])

/** “创造模式”门禁错误码：客户端据此弹确认框或提示开关。 */
const CREATIVE_REQUIRED = 'CREATIVE_REQUIRED'
const CONFIRM_REQUIRED = 'CONFIRM_REQUIRED'
const INVALID_TOOL = 'INVALID_TOOL'
const UNKNOWN_TOOL = 'UNKNOWN_TOOL'

class WorkbenchError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'WorkbenchError'
    this.code = code
  }
}

// 写/系统/清理工具集合与判据统一放在 tool-policy.js（唯一真源），
// 因为预设作用域内的收敛插件（policy.js）也要用同一份，不能各写一套。
import {
  CLEANUP_TOOLS,
  SYSTEM_PATTERN,
  SYSTEM_TOOLS,
  WRITE_PATTERN,
  WRITE_TOOLS,
} from './tool-policy.js'

const CATEGORY_ORDER = ['target', 'function', 'string', 'graph', 'annotate', 'platform', 'runtime', 'device', 'web', 'evidence', 'other']

/** 归类表：未命中的工具再按键名前缀兜底。 */
const CATEGORY_BY_TOOL = {
  open_binary: 'target', close_binary: 'target', binary_session: 'target', binary_overview: 'target',
  list_documents: 'target', list_architectures: 'target', current_address: 'target', current_document: 'target',
  current_procedure: 'target', get_navigation_context: 'target', goto_address: 'target',
  next_address: 'target', prev_address: 'target',

  list_procedures: 'function', search_procedures: 'function', procedure_info: 'function',
  procedure_pseudo_code: 'function', procedure_assembly: 'function', procedure_callers: 'function',
  procedure_callees: 'function', procedure_references: 'function', procedure_address: 'function',
  read_function_instructions: 'function', analyze_function: 'function', batch_decompile: 'function',
  decompile_jeb_item: 'function', inspect_native_instruction: 'function', inspect_native_api: 'function',
  inspect_native_dispatch_metadata: 'function', resolve_containing_procedure: 'function', analyze_swift_types: 'function',
  demangle_swift: 'function', get_objc_classes: 'function', get_objc_protocols: 'function',

  list_strings: 'string', search_strings: 'string', list_names: 'string', list_segments: 'string',
  read_bytes: 'string', search_bytes: 'string', inspect_address_context: 'string',

  get_call_graph: 'graph', trace_call_path: 'graph', build_call_path: 'graph', xrefs: 'graph',
  find_xrefs_to_name: 'graph', resolve_native_call_targets: 'graph', trace_feature: 'graph',
  trace_native_values: 'graph', trace_native_ui_action: 'graph', trace_android_references: 'graph',
  trace_dylib_resolution: 'graph', trace_javascript_semantics: 'graph', trace_web_module_imports: 'graph',
  trace_web_source_location: 'graph',

  set_address_name: 'annotate', set_addresses_names: 'annotate', set_comment: 'annotate',
  set_inline_comment: 'annotate', annotate_native_function: 'annotate', set_bookmark: 'annotate',
  unset_bookmark: 'annotate', list_bookmarks: 'annotate', comment: 'annotate', inline_comment: 'annotate',

  inspect_artifact: 'platform', extract_artifact: 'platform', extract_firmware: 'platform',
  project_android_application_graph: 'platform', project_apple_application_graph: 'platform',
  project_harmony_application_graph: 'platform', project_managed_application_graph: 'platform',
  analyze_javascript_application: 'platform', analyze_web_bundle: 'platform',
  inspect_android_package: 'platform', inspect_android_class: 'platform', inspect_android_method: 'platform',
  decode_android_resources: 'platform', inspect_dart_aot: 'platform', identify_flutter_build: 'platform',
  inspect_macho: 'platform', inspect_managed_artifact: 'platform', inspect_managed_members: 'platform',
  inspect_managed_native_boundaries: 'platform', inspect_wasm_artifact: 'platform',
  inspect_evm_interface: 'platform', inspect_pe_resources: 'platform', inspect_sqlite_database: 'platform',
  inspect_keyed_archive: 'platform', inspect_asset_catalog: 'platform', decode_interface_builder: 'platform',
  inspect_plist: 'platform', inspect_signature: 'platform', inspect_electron_fuses: 'platform',
  inspect_go_binary: 'platform', inspect_rust_binary: 'platform', inspect_binary_layout: 'platform',
  inspect_firmware_regions: 'platform', decode_signal_recording: 'platform', inspect_signal_decoders: 'platform',
  inspect_packet_capture: 'platform', inspect_packet_fields: 'platform', inspect_web_network_capture: 'platform',

  start_gdb_session: 'runtime', gdb_console: 'runtime', gdb_session_status: 'runtime',
  start_rizin_debug_session: 'runtime', rizin_debug_command: 'runtime', rizin_debug_session_status: 'runtime',
  execute_rizin_command: 'runtime', inspect_with_objdump: 'runtime', capture_process_scenario: 'runtime',
  instrument_with_frida: 'runtime', start_frida_session: 'runtime', load_frida_script: 'runtime',
  unload_frida_script: 'runtime', resume_frida_session: 'runtime', frida_session_status: 'runtime',
  list_frida_devices: 'runtime', list_frida_processes: 'runtime', list_cutter_sessions: 'runtime',
  cutter_command: 'runtime', open_jeb_project: 'runtime', list_jeb_units: 'runtime', inspect_jeb_client: 'runtime',
  capture_native_ui_scenario: 'runtime', observe_native_calls: 'runtime', observe_native_ui: 'runtime',

  list_adb_devices: 'device', inspect_adb_client: 'device', inspect_adb_device: 'device',
  inspect_adb_display: 'device', inspect_adb_package: 'device', inspect_adb_window: 'device',
  list_adb_packages: 'device', list_adb_processes: 'device', list_adb_services: 'device',
  list_adb_features: 'device', list_adb_directory: 'device', pull_adb_file: 'device',
  pull_adb_package: 'device', push_adb_file: 'device', install_adb_package: 'device',
  uninstall_adb_package: 'device', start_adb_activity: 'device', start_adb_app: 'device',
  stop_adb_app: 'device', read_adb_logcat: 'device', read_adb_setting: 'device',
  collect_adb_bugreport: 'device', capture_adb_screen: 'device', resolve_adb_packages: 'device',

  list_browser_targets: 'web', list_electron_targets: 'web', list_javascript_runtime_targets: 'web',
  inspect_web_page: 'web', inspect_electron_page: 'web', inspect_web_event_listeners: 'web',
  observe_web_session: 'web', observe_web_execution: 'web', capture_browser_scenario: 'web',
  capture_web_screenshot: 'web', capture_electron_scenario: 'web', discover_webmcp_tools: 'web',
  observe_javascript_runtime: 'web', reconcile_javascript_runtime: 'web', export_web_scripts: 'web',
  recover_javascript_sources: 'web',

  compare_functions: 'evidence', compare_artifacts: 'evidence', compare_bundles: 'evidence',
  compare_application_versions: 'evidence', compare_managed_members: 'evidence',
  compare_wasm_interfaces: 'evidence', compare_web_captures: 'evidence', compare_web_screenshots: 'evidence',
  compare_process_captures: 'evidence', compare_source_to_bundle: 'evidence',
  compare_javascript_export_shapes: 'evidence', find_changed_behavior: 'evidence',
  correlate_static_and_runtime: 'evidence', build_reconstruction_obligation_ledger: 'evidence',
  evaluate_reconstruction_coverage: 'evidence', verify_reconstruction: 'evidence',
  verify_managed_native_boundaries: 'evidence', verify_unknown_resolution: 'evidence',
  record_unknown: 'evidence', update_unknown: 'evidence', list_unknowns: 'evidence',
  get_evidence_bundle: 'evidence', export_evidence_bundle: 'evidence', import_evidence_bundle: 'evidence',
  import_managed_reconstruction: 'evidence',
}

function riskOf(tool) {
  if (CLEANUP_TOOLS.has(tool)) return 'read'
  if (WRITE_TOOLS.has(tool)) return 'write'
  if (SYSTEM_TOOLS.has(tool)) return 'system'
  if (WRITE_PATTERN.test(tool)) return 'write'
  if (SYSTEM_PATTERN.test(tool)) return 'system'
  return 'read'
}

function categoryOf(tool) {
  const explicit = CATEGORY_BY_TOOL[tool]
  if (explicit) return explicit
  if (/^(set_|annotate_|record_|update_)/.test(tool)) return 'annotate'
  if (/^(compare_|verify_|find_changed|correlate_)/.test(tool)) return 'evidence'
  if (/adb|android/.test(tool)) return 'device'
  if (/(browser|electron|javascript|webmcp|dart|flutter|web_)/.test(tool)) return 'web'
  if (/(gdb|rizin|cutter|frida|jeb|objdump|debug|scenario|instrument)/.test(tool)) return 'runtime'
  if (/(graph|trace_|xrefs|call_path)/.test(tool)) return 'graph'
  if (/(procedure|function|decompile)/.test(tool)) return 'function'
  if (/(string|name|byte|segment|address)/.test(tool)) return 'string'
  if (/(inspect_|identify_|decode_|analyze_|extract_|project_|inventory_)/.test(tool)) return 'platform'
  return 'other'
}

function toolKey(value) {
  const text = asString(value).trim()
  if (text === '') return ''
  return text.startsWith(TOOL_PREFIX) ? text.slice(TOOL_PREFIX.length) : text
}

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function messageOf(error) {
  return error && error.message ? String(error.message) : String(error)
}

const ZH_MESSAGE_RULES = [
  [/does not support analysis views/i, '该证据本身是视图，不能再次展开；请对产生它的结果使用“查看父证据”。'],
  [/does not support this target|target_kind_unsupported|target_unsupported|unsupported target/i, '当前分析引擎不支持这种目标；请换引擎，或先解包出可执行文件再打开。'],
  [/Hopper integration is not supported on win32/i, 'Windows 上不支持 Hopper。'],
  [/Ghidra v1 imports executable targets, not archive targets/i, 'Ghidra 只分析可执行文件，不分析压缩包。'],
  [/Native macOS utilities require macOS/i, '这些 macOS 工具只能在 macOS 上使用。'],
  [/not configured|provider_missing/i, '缺少依赖或未配置；请按提示设置对应的外部工具/环境变量。'],
  [/Request timed out|timed out|timeout/i, '请求超时；首次分析大目标可能较久，请稍后重试，或换更小的样本。'],
  [/CREATIVE_REQUIRED/i, '需要先在工作台开启创造模式。'],
  [/CONFIRM_REQUIRED/i, '需要明确确认后才能执行。'],
  [/USER_ONLY/i, '这个操作只能由用户在界面完成。'],
  [/CONTAINER_TARGET/i, '这是容器目标（APK/ZIP 等），原生函数/字符串视图不适用；请用容器清单或平台工具。'],
  [/INVALID_EVIDENCE/i, '证据编号格式不对。'],
  [/UNSUPPORTED_EVIDENCE_VIEW/i, '这条证据不能作为父证据再次展开。'],
  [/Unknown action|未知 action/i, '未知操作。'],
  [/REA 工具不可用/i, 'REA 工具不可用，请确认 REA MCP 已连接。'],
]

function translatePhrase(text) {
  const source = String(text ?? '')
  for (const [pattern, replacement] of ZH_MESSAGE_RULES) {
    if (pattern.test(source)) return replacement
  }
  return null
}

function translateReaPayload(text) {
  const trimmed = String(text ?? '').trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed = JSON.parse(trimmed)
    const payload = parsed && typeof parsed === 'object' ? parsed.error : null
    if (!payload || typeof payload !== 'object') return null
    const message = String(payload.message ?? '')
    const code = String(payload.code ?? '')
    const translated = translatePhrase(message) ?? message
    return code === '' ? translated : `${translated}（错误码：${code}）`
  } catch {
    return null
  }
}

function localizeLimitation(text) {
  const source = String(text ?? '')
  if (/does not execute the artifact|bounded static hypotheses/i.test(source)) {
    return '只做有界静态推断，不执行目标，也不声称覆盖格式语义。'
  }
  if (/central-directory entries only/i.test(source)) {
    return '只列 ZIP 中央目录条目；签名块、注释等非条目字节不在清单内。'
  }
  if (/Unicode case folding/i.test(source)) {
    return '英文大小写折叠下可能有重名，比较结果不代表文件系统行为。'
  }
  if (/auto-analysis complete/i.test(source)) {
    return 'Ghidra 自动分析完成后才开始提供服务；未完成时不会返回部分结果。'
  }
  if (/does not load the target assembly|never loads the target/i.test(source)) {
    return '不会加载或执行目标程序集。'
  }
  return null
}

function asString(value) {
  return typeof value === 'string' ? value : ''
}

function asInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  const v = Math.trunc(n)
  return Math.min(Math.max(v, min), max)
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/** 明确的本机回环地址。注意：若 webServer 位于反向代理之后，它会一律呈现为回环。 */
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function remoteAddress(req) {
  return req.socket && req.socket.remoteAddress ? String(req.socket.remoteAddress) : ''
}

/**
 * 同源校验。两段式：
 *   1. 来源地址**明确非回环**时直接拒绝（fail-closed）；
 *   2. 回环或地址未知时，回落到 Origin 与 Host 比对。
 *
 * 第 2 段的"地址未知"分支是为了兼容非 TCP 载体（本地套接字等）不暴露 remoteAddress 的情况，
 * 此时不放弃 Origin 校验，也不直接放行。
 *
 * 已知局限（审计 N-04）：本桥**没有令牌**。若用户开启远程访问且流量经本机反向代理转发，
 * remoteAddress 会呈现为回环，此函数无法区分。彻底解决需要注入一次性令牌，
 * 那属于跨 Host/Client 半侧改造，尚未实现，故此处只做纵深防御，不宣称已闭环。
 */
function sameOrigin(req) {
  const remote = remoteAddress(req)
  if (remote !== '' && !LOOPBACK_ADDRESSES.has(remote)) return false

  const origin = req.headers.origin
  const host = req.headers.host
  if (typeof origin === 'string' && origin !== '') {
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  // 走到这里说明没有 Origin 头：只有已确认回环才放行；地址未知则拒绝（fail-closed）
  return remote !== ''
}

function cleanPathInput(value) {
  let text = asString(value).trim()
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'")))) {
    text = text.slice(1, -1).trim()
  }
  if (text.startsWith('~')) text = join(homedir(), text.slice(1))
  return text
}

function uniquePaths(values) {
  const seen = new Set()
  const result = []
  for (const value of values) {
    if (typeof value !== 'string' || value === '') continue
    const key = process.platform === 'win32' ? value.toLowerCase() : value
    if (seen.has(key)) continue
    seen.add(key)
    result.push(value)
  }
  return result
}

async function pathExists(path) {
  try {
    await fsStat(path)
    return true
  } catch {
    return false
  }
}

function defaultDirectory(ctx) {
  try {
    const workingDirectory = ctx.get('workingDirectory')
    if (workingDirectory && typeof workingDirectory.defaultDirectory === 'string' && workingDirectory.defaultDirectory !== '') {
      return workingDirectory.defaultDirectory
    }
  } catch {
    /* workingDirectory 是可选服务 */
  }
  return process.cwd()
}

function pathSearchCandidates(name) {
  if (/[\\/]/.test(name)) return []
  const dirs = (process.env.PATH || '').split(delimiter).filter(Boolean)
  const extensions = process.platform === 'win32'
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : ['']
  const names = [name]
  if (process.platform === 'win32' && extname(name) === '') {
    for (const ext of extensions) {
      names.push(name + ext.toLowerCase(), name + ext.toUpperCase())
    }
  }
  const candidates = []
  for (const dir of dirs) {
    for (const candidate of names) candidates.push(join(dir, candidate))
  }
  return candidates
}

/**
 * 把用户输入解析为绝对路径。
 * 依次尝试：当前目标目录、工作区、进程当前目录、HOME、PATH。
 * 因此 `where.exe`、`samples\\a.exe`、`~/a.bin` 都可以直接打开。
 */
async function resolveInputPath(ctx, state, input) {
  const raw = cleanPathInput(input)
  if (raw === '') throw new Error('请输入文件路径、文件名，或把文件拖入分析区。')
  if (isAbsolute(raw)) {
    if (await pathExists(raw)) return resolvePath(raw)
    throw new Error(`路径不存在：${raw}`)
  }
  const bases = uniquePaths([
    state.target?.path ? dirname(state.target.path) : null,
    defaultDirectory(ctx),
    process.cwd(),
    homedir(),
  ])
  const tried = []
  for (const base of bases) {
    const candidate = resolvePath(base, raw)
    tried.push(candidate)
    if (await pathExists(candidate)) return candidate
  }
  for (const candidate of pathSearchCandidates(raw)) {
    tried.push(candidate)
    if (await pathExists(candidate)) return candidate
  }
  const preview = tried.slice(0, 12).map((item) => `  · ${item}`).join('\n')
  throw new Error(`找不到 "${raw}"。\n已尝试：\n${preview}${tried.length > 12 ? `\n  · … 其余 ${tried.length - 12} 个候选` : ''}`)
}

function defaultBrowsePath(ctx, state) {
  if (state.target?.path) return dirname(state.target.path)
  return defaultDirectory(ctx)
}

/**
 * 上传目录：放在 DSH_HOME 下的私有目录，不再用全用户共享的 %TEMP%（审计 N-02）。
 * 共享临时目录里其它本机用户/进程可写，存在竞争替换风险。
 */
function uploadDirectory() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'rea-workbench', 'uploads')
}

/** 正在进行中的上传数（N-01：并发上限） */
let activeUploads = 0

/** 统计上传目录当前占用字节数，供累计配额判定使用 */
async function uploadBytes() {
  const directory = uploadDirectory()
  let entries
  try {
    entries = await readdir(directory)
  } catch {
    return 0
  }
  let total = 0
  for (const entry of entries) {
    try {
      const info = await fsStat(join(directory, entry))
      if (info.isFile()) total += info.size
    } catch {
      /* 单个文件统计失败按 0 计，不阻塞上传 */
    }
  }
  return total
}

function sanitizeUploadName(value) {
  const name = basename(asString(value) || 'sample.bin')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '_')
    .slice(0, 96)
  return name === '' || name === '.' || name === '..' ? 'sample.bin' : name
}

async function pruneUploads() {
  const directory = uploadDirectory()
  let entries
  try {
    entries = await readdir(directory)
  } catch {
    return
  }
  const cutoff = Date.now() - UPLOAD_RETENTION_MS
  for (const entry of entries) {
    const path = join(directory, entry)
    try {
      const info = await fsStat(path)
      if (info.isFile() && info.mtimeMs < cutoff) await unlink(path)
    } catch {
      /* 单个文件清理失败不影响启动 */
    }
  }
}

async function handleUpload(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'POST only' })
    return
  }
  if (!sameOrigin(req)) {
    sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
    return
  }
  const length = Number(req.headers['content-length'])
  if (Number.isFinite(length) && length > MAX_UPLOAD_BYTES) {
    sendJson(res, 413, { ok: false, error: `文件超过单次上限 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MiB` })
    return
  }
  if (activeUploads >= MAX_CONCURRENT_UPLOADS) {
    sendJson(res, 429, { ok: false, error: `并发上传已达上限（${MAX_CONCURRENT_UPLOADS}），请等待当前上传结束` })
    return
  }

  activeUploads += 1
  let filePath = ''
  try {
    // 累计配额：先算已用量，再判断这次会不会超（N-01）
    const used = await uploadBytes()
    const incoming = Number.isFinite(length) ? length : 0
    if (used + incoming > MAX_TOTAL_UPLOAD_BYTES) {
      sendJson(res, 413, {
        ok: false,
        error: `上传目录已用 ${Math.round(used / 1024 / 1024)} MiB，超出累计配额 ${Math.round(MAX_TOTAL_UPLOAD_BYTES / 1024 / 1024)} MiB；请先清理 ${uploadDirectory()}`,
      })
      return
    }

    const url = new URL(req.url || UPLOAD_PATH, 'http://127.0.0.1')
    const name = sanitizeUploadName(url.searchParams.get('name'))
    const directory = uploadDirectory()
    await mkdir(directory, { recursive: true })
    filePath = join(directory, `${Date.now()}-${randomUUID().slice(0, 8)}-${name}`)
    let received = 0
    const limiter = new Transform({
      transform(chunk, _encoding, callback) {
        received += chunk.length
        if (received > MAX_UPLOAD_BYTES) {
          callback(new Error(`文件超过单次上限 ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MiB`))
          return
        }
        callback(null, chunk)
      },
    })
    await pipeline(req, limiter, createWriteStream(filePath))
    const info = await fsStat(filePath)
    if (!info.isFile() || info.size === 0) throw new Error('上传内容为空')
    sendJson(res, 200, { ok: true, path: filePath, name, size: info.size })
  } catch (error) {
    if (filePath !== '') {
      try { await unlink(filePath) } catch { /* 已删除或从未创建 */ }
    }
    try {
      sendJson(res, 400, { ok: false, error: messageOf(error) })
    } catch {
      /* 客户端已断开 */
    }
  } finally {
    activeUploads -= 1
  }
}

/** 从 MCP 内容数组提取文本；REA 的 JSON 都走 text block。 */
function contentText(value) {
  if (typeof value === 'string') return value
  if (value && Array.isArray(value.content)) {
    return value.content
      .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n')
  }
  if (value && typeof value.text === 'string') return value.text
  return ''
}

/**
 * REA 工具结果的统一拆封：
 *   1. normalized_result 优先；
 *   2. raw_result.value（带 limitations 的包装）次之；
 *   3. raw_result / result / 整个对象兜底。
 */
function unwrapRea(value) {
  const text = contentText(value)
  let envelope = null
  if (text !== '') {
    try {
      const parsed = JSON.parse(text)
      if (parsed !== null && typeof parsed === 'object') envelope = parsed
    } catch {
      /* 纯文本结果，例如错误或说明 */
    }
  }
  if (envelope === null && value && typeof value === 'object' && !Array.isArray(value)) envelope = value

  let data = envelope
  if (envelope && Object.prototype.hasOwnProperty.call(envelope, 'normalized_result') && envelope.normalized_result !== null && envelope.normalized_result !== undefined) {
    data = envelope.normalized_result
  } else if (envelope && Object.prototype.hasOwnProperty.call(envelope, 'raw_result') && envelope.raw_result !== null && envelope.raw_result !== undefined) {
    const raw = envelope.raw_result
    data = raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'value')
      ? raw.value
      : raw
  } else if (envelope && Object.prototype.hasOwnProperty.call(envelope, 'result')) {
    data = envelope.result
  } else if (envelope === null && text !== '') {
    data = text
  }

  const limitations = envelope && Array.isArray(envelope.limitations) ? envelope.limitations : []

  return {
    data,
    envelope,
    text,
    evidenceId: envelope && typeof envelope.evidence_id === 'string' ? envelope.evidence_id : null,
    limitations,
    limitationsZh: limitations.map((item) => localizeLimitation(item)).filter((item) => item !== null),
    authority: envelope && typeof envelope.authority === 'string' ? envelope.authority : null,
    confidence: envelope && typeof envelope.confidence === 'string' ? envelope.confidence : null,
    coverage: envelope && envelope.relationship_coverage && typeof envelope.relationship_coverage === 'object'
      ? envelope.relationship_coverage
      : null,
  }
}

function resolveReaTool(ctx, rawName) {
  const publicName = `mcp__rea__${rawName}`
  const scopes = [undefined]
  try {
    const agents = ctx.get('agents')
    if (agents && typeof agents.list === 'function') {
      for (const agent of agents.list()) scopes.push(agent)
    }
  } catch {
    /* agents 是可选服务 */
  }
  for (const scope of scopes) {
    const definition = scope === undefined ? ctx.tools.get(publicName) : ctx.tools.get(publicName, scope)
    if (definition !== undefined) return { definition, scope }
  }
  return null
}

function createState() {
  return {
    target: null,
    overview: null,
    procedures: null,
    strings: null,
    names: null,
    segments: null,
    session: null,
    container: null,
    log: [],
    seq: 0,
    mutation: Promise.resolve(),
    /** 创造模式：由界面显式开启，模型工具无法开启。 */
    creative: { enabled: false, since: null },
    /** 授权范围声明：undefined 表示还没从磁盘读取，null 表示未声明。 */
    authorization: undefined,
    deep: null,
    proxy: null,
    catalog: null,
    schemas: new Map(),
  }
}

function record(state, entry) {
  state.log.push({ at: new Date().toISOString(), ...entry })
  if (state.log.length > 200) state.log.splice(0, state.log.length - 200)
}

/**
 * 调用一个 REA MCP 工具。
 * 直接调用工具定义的 execute，避免经过模型工具批处理与策略层；
 * 这里只暴露只读分析动作和一个显式的 open/close。
 */
function targetSnapshot(state) {
  if (!state.target) return null
  return {
    path: asString(state.target.path) || null,
    sha256: asString(state.target.sha256) || null,
    format: asString(state.target.format) || null,
  }
}

function extractUnknowns(data) {
  if (!data || typeof data !== 'object') return []
  const pools = [data.unknowns, data.residual_unknowns, data.unknown]
  const out = []
  for (const pool of pools) {
    if (!Array.isArray(pool)) continue
    for (const item of pool) {
      if (typeof item === 'string') {
        out.push({ id: null, question: item })
      } else if (item && typeof item === 'object') {
        const id = asString(item.unknown_id) || asString(item.id)
        const question = asString(item.question) || asString(item.summary) || asString(item.reason)
        if (id !== '' || question !== '') out.push({ id: id || null, question: question || null })
      }
    }
  }
  return out.slice(0, 20)
}

function extractCoverage(data) {
  if (!data || typeof data !== 'object' || !data.coverage || typeof data.coverage !== 'object') return null
  const source = data.coverage
  const out = {}
  for (const key of ['status', 'examined', 'total', 'next_offset', 'exhausted']) {
    if (source[key] !== undefined) out[key] = source[key]
  }
  return Object.keys(out).length === 0 ? null : out
}

async function callRea(ctx, state, rawName, args, options = {}) {
  const found = resolveReaTool(ctx, rawName)
  if (found === null) {
    throw new Error(`REA 工具不可用：mcp__rea__${rawName}（请确认 REA MCP 已连接）`)
  }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? CALL_TIMEOUT_MS)
  const started = Date.now()
  state.seq += 1
  const callId = `rea-workbench-${state.seq}`
  const execution = {
    callId,
    rootCallId: callId,
    name: `mcp__rea__${rawName}`,
    arguments: args ?? {},
    agent: found.scope,
    signal: controller.signal,
    deferContext() {},
    concludeTurn() {},
  }
  try {
    const value = await found.definition.execute(args ?? {}, execution)
    const result = unwrapRea(value)
    record(state, {
      op: rawName,
      tool: `mcp__rea__${rawName}`,
      ms: Date.now() - started,
      ok: true,
      evidenceId: result.evidenceId,
      limitations: result.limitations,
      unknowns: extractUnknowns(result.data),
      coverage: result.coverage,
      authority: result.authority,
      confidence: result.confidence,
      parentEvidenceId: result.data && typeof result.data.parent_evidence_id === 'string' ? result.data.parent_evidence_id : null,
      target: targetSnapshot(state),
      ...(options.meta ?? {}),
    })
    return result
  } catch (error) {
    record(state, {
      op: rawName,
      tool: `mcp__rea__${rawName}`,
      ms: Date.now() - started,
      ok: false,
      error: messageOf(error),
      ...(options.meta ?? {}),
    })
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

function textValue(value) {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  if (typeof value === 'object' && typeof value.value === 'string') return value.value
  return JSON.stringify(value, null, 2)
}

function clipText(value, limit = MAX_TEXT) {
  const text = typeof value === 'string' ? value : textValue(value)
  if (text.length <= limit) return { text, truncated: false }
  return { text: text.slice(0, limit), truncated: true }
}

function normalizeProcedures(data) {
  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.procedures)
      ? data.procedures
      : data && Array.isArray(data.items)
        ? data.items
        : []
  const items = list.map((item) => {
    if (typeof item === 'string') {
      return { address: item, name: item, external: item.startsWith('EXTERNAL:'), thunk: false }
    }
    const meta = item && typeof item.procedure === 'object' ? item.procedure : {}
    return {
      address: asString(item?.address ?? item?.entry ?? item?.address_text),
      name: asString(item?.value ?? item?.name ?? item?.label),
      external: meta.external === true || asString(item?.address).startsWith('EXTERNAL:'),
      thunk: meta.thunk === true,
      thunkTarget: meta.thunk_target ?? null,
    }
  }).filter((item) => item.address !== '' || item.name !== '')
  items.sort((a, b) => {
    if (a.external !== b.external) return a.external ? 1 : -1
    const av = a.address.startsWith('0x') ? Number.parseInt(a.address.slice(2), 16) : Number.MAX_SAFE_INTEGER
    const bv = b.address.startsWith('0x') ? Number.parseInt(b.address.slice(2), 16) : Number.MAX_SAFE_INTEGER
    if (Number.isFinite(av) && Number.isFinite(bv) && av !== bv) return av - bv
    return a.name.localeCompare(b.name)
  })
  return items
}

function normalizeStrings(data) {
  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.strings)
      ? data.strings
      : data && Array.isArray(data.items)
        ? data.items
        : []
  return list.map((item) => {
    const meta = item && typeof item.string === 'object' ? item.string : {}
    return {
      address: asString(item?.address ?? item?.entry),
      value: asString(item?.value ?? item?.name ?? item?.text),
      encoding: asString(meta.encoding ?? item?.encoding),
      termination: asString(meta.termination ?? item?.termination),
      byteLength: Number.isFinite(Number(meta.byte_length ?? item?.byte_length))
        ? Number(meta.byte_length ?? item.byte_length)
        : null,
    }
  }).filter((item) => item.address !== '' || item.value !== '')
}

function normalizeNames(data) {
  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.names)
      ? data.names
      : data && Array.isArray(data.items)
        ? data.items
        : []
  return list.map((item) => ({
    address: asString(item?.address ?? item?.entry),
    name: asString(item?.value ?? item?.name ?? item?.label),
  })).filter((item) => item.address !== '' || item.name !== '')
}

function pageSlice(items, offset, limit) {
  const total = items.length
  const start = Math.min(Math.max(offset, 0), total)
  return { items: items.slice(start, start + limit), total, offset: start, limit }
}

function summarizeSession(session) {
  if (!session || typeof session !== 'object') return { open: false }
  const binding = session.analysis_provider_binding
  return {
    open: session.open === true,
    cleanupPending: session.cleanup_pending === true,
    provider: binding && typeof binding === 'object'
      ? (binding.provider?.id ?? binding.id ?? binding.provider_id ?? null)
      : null,
    providerName: binding && typeof binding === 'object'
      ? (binding.provider?.name ?? binding.name ?? null)
      : null,
    server: session.server_identity?.server ?? null,
    skill: session.skill ?? null,
    alignment: session.alignment ?? null,
    targetSupport: session.target_support ?? null,
  }
}

function formatError(error) {
  const text = messageOf(error)
  const payload = translateReaPayload(text)
  if (payload !== null) return payload
  const translated = translatePhrase(text)
  if (translated !== null) return translated
  if (/timed out|timeout/i.test(text)) {
    return `${text}。REA 首次分析大型目标可能需要更久；请稍后重试，或先对更小的样本执行分析。`
  }
  return text
}

function clipDescription(value) {
  const text = asString(value).replace(/\s+/g, ' ').trim()
  return text.length > 320 ? `${text.slice(0, 317)}…` : text
}

/**
 * 枚举 ctx.tools 中的全部 mcp__rea__* 定义。
 * 优先根作用域，再依次尝试每个活动 Agent 的作用域；同名工具只保留第一个。
 */
function reaDefinitions(ctx) {
  const found = new Map()
  const scopes = [undefined]
  try {
    const agents = ctx.get('agents')
    if (agents && typeof agents.list === 'function') {
      for (const agent of agents.list()) scopes.push(agent)
    }
  } catch {
    /* agents 是可选服务 */
  }
  for (const scope of scopes) {
    let definitions = []
    try {
      definitions = scope === undefined ? ctx.tools.definitions() : ctx.tools.definitions(scope)
    } catch {
      continue
    }
    if (!Array.isArray(definitions)) continue
    for (const definition of definitions) {
      const name = definition && typeof definition.name === 'string' ? definition.name : ''
      if (!name.startsWith(TOOL_PREFIX) || found.has(name)) continue
      found.set(name, { definition, scope })
    }
  }
  return found
}

/** 构建“物品栏”目录：名称、分类、风险等级与说明；不携带大体积参数 schema。 */
async function buildCatalog(ctx, state, options = {}) {
  const fresh = state.catalog !== null && state.catalog.expiresAt > Date.now()
  if (fresh && options.refresh !== true) return state.catalog
  const found = reaDefinitions(ctx)
  const tools = []
  for (const [wire, entry] of found) {
    const name = wire.slice(TOOL_PREFIX.length)
    tools.push({
      name,
      wire,
      category: categoryOf(name),
      risk: riskOf(name),
      description: clipDescription(entry.definition?.description),
    })
  }
  if (tools.length === 0) {
    for (const name of Object.keys(CATEGORY_BY_TOOL)) {
      tools.push({ name, wire: `${TOOL_PREFIX}${name}`, category: categoryOf(name), risk: riskOf(name), description: '' })
    }
  }
  tools.sort((a, b) => {
    const ai = CATEGORY_ORDER.indexOf(a.category)
    const bi = CATEGORY_ORDER.indexOf(b.category)
    if (ai !== bi) return ai - bi
    return a.name.localeCompare(b.name)
  })
  const counts = new Map()
  for (const tool of tools) counts.set(tool.category, (counts.get(tool.category) ?? 0) + 1)
  state.catalog = {
    tools,
    categories: CATEGORY_ORDER.filter((id) => counts.has(id)).map((id) => ({ id, count: counts.get(id) })),
    generatedAt: new Date().toISOString(),
    expiresAt: Date.now() + 60_000,
    source: found.size > 0 ? 'tools' : 'fallback',
  }
  return state.catalog
}

async function catalogView(ctx, state, request) {
  const catalog = await buildCatalog(ctx, state, { refresh: request.refresh === true })
  return {
    tools: catalog.tools,
    categories: catalog.categories,
    total: catalog.tools.length,
    generatedAt: catalog.generatedAt,
    source: catalog.source,
    creative: state.creative,
  }
}

/** 按需返回单个工具的 JSON Schema，供客户端生成参数表单。 */
async function toolSchema(ctx, state, request) {
  const name = toolKey(request.tool)
  if (name === '') throw new WorkbenchError(INVALID_TOOL, 'tool 不能为空')
  const catalog = await buildCatalog(ctx, state)
  const entry = catalog.tools.find((item) => item.name === name)
  if (entry === undefined) throw new WorkbenchError(UNKNOWN_TOOL, `REA 没有提供工具：${name}`)
  const cached = state.schemas.get(name)
  if (cached !== undefined) return cached
  const found = resolveReaTool(ctx, name)
  const definition = found?.definition
  const raw = definition && (definition.parameters ?? definition.inputSchema ?? definition.schema)
  const view = {
    name,
    description: entry.description,
    risk: entry.risk,
    category: entry.category,
    parameters: raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : null,
  }
  if (view.parameters !== null) state.schemas.set(name, view)
  return view
}

/**
 * 通用调用：把任意 REA 工具的参数原样转发。
 * 读操作随时可用；写操作/系统操作需要创造模式已开启，且调用方显式 confirm。
 */
async function invokeTool(ctx, state, request, caller) {
  const name = toolKey(request.tool)
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new WorkbenchError(INVALID_TOOL, `非法的工具名：${name || '(空)'}`)
  const catalog = await buildCatalog(ctx, state)
  const entry = catalog.tools.find((item) => item.name === name)
  if (entry === undefined) throw new WorkbenchError(UNKNOWN_TOOL, `REA 没有提供工具：${name}`)
  const risk = entry.risk
  if (risk !== 'read') {
    if (!state.creative.enabled) {
      throw new WorkbenchError(
        CREATIVE_REQUIRED,
        `「${name}」属于${risk === 'write' ? '写操作' : '系统操作'}。请先在工作台标题栏开启“创造模式”。`,
      )
    }
    if (request.confirm !== true) {
      throw new WorkbenchError(CONFIRM_REQUIRED, `「${name}」会改变目标或宿主状态，执行前需要确认。`)
    }
  }
  let args = request.args
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args)
    } catch {
      throw new WorkbenchError('INVALID_ARGS', '参数不是合法 JSON。')
    }
  }
  if (args === undefined || args === null) args = {}
  if (typeof args !== 'object' || Array.isArray(args)) throw new WorkbenchError('INVALID_ARGS', '参数必须是 JSON 对象。')
  if (JSON.stringify(args).length > MAX_TEXT) throw new WorkbenchError('INVALID_ARGS', '参数过大。')
  const timeoutMs = asInt(request.timeoutMs, risk === 'read' ? CALL_TIMEOUT_MS : 120_000, 5_000, 600_000)
  const started = Date.now()
  const result = await callRea(ctx, state, name, args, {
    timeoutMs,
    meta: { risk, creative: state.creative.enabled, caller },
  })
  const payload = typeof result.data === 'string' ? result.data : JSON.stringify(result.data, null, 2)
  const clipped = clipText(payload ?? '')
  return {
    tool: name,
    risk,
    ms: Date.now() - started,
    text: clipped.text,
    truncated: clipped.truncated,
    evidenceId: result.evidenceId,
    limitations: result.limitations,
    limitationsZh: result.limitationsZh,
  }
}

function setCreative(state, enabled) {
  const next = enabled === true
  if (state.creative.enabled !== next) {
    state.creative = { enabled: next, since: next ? new Date().toISOString() : null }
    record(state, { op: 'creative', tool: 'rea-workbench', ms: 0, ok: true, creative: next })
  }
  return { ...state.creative }
}

const AUTH_BASES = new Set(['own', 'open-source', 'written-license'])

function authorizationFilePath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'rea-workbench', 'authorization.json')
}

function normalizeAuthorization(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const basis = asString(value.basis).trim()
  if (!AUTH_BASES.has(basis)) return null
  const product = asString(value.product).trim()
  if (product === '') return null
  return {
    product,
    version: asString(value.version).trim() || null,
    basis,
    reference: asString(value.reference).trim() || null,
    scope: asString(value.scope).trim() || null,
    declaredAt: asString(value.declaredAt).trim() || new Date().toISOString(),
    expiresAt: asString(value.expiresAt).trim() || null,
  }
}

function authorizationActive(value) {
  if (value === null) return false
  if (value.expiresAt === null) return true
  const time = Date.parse(value.expiresAt)
  return Number.isFinite(time) && time > Date.now()
}

async function readAuthorization(state) {
  if (state.authorization !== undefined) return state.authorization
  try {
    const raw = await readFile(authorizationFilePath(), 'utf8')
    state.authorization = normalizeAuthorization(JSON.parse(raw))
  } catch {
    state.authorization = null
  }
  return state.authorization
}

async function authorizationView(state) {
  const authorization = await readAuthorization(state)
  return { authorization, active: authorizationActive(authorization), path: authorizationFilePath() }
}

async function declareAuthorization(state, request) {
  const basis = asString(request.basis).trim()
  if (!AUTH_BASES.has(basis)) {
    throw new WorkbenchError('INVALID_AUTHORIZATION', '授权基础必须是 own / open-source / written-license 之一。')
  }
  const product = asString(request.product).trim()
  if (product === '') throw new WorkbenchError('INVALID_AUTHORIZATION', '请填写产品/项目名称。')
  const reference = asString(request.reference).trim()
  if (basis === 'written-license' && reference === '') {
    throw new WorkbenchError('INVALID_AUTHORIZATION', '书面授权必须填写授权编号或链接。')
  }
  const expiresAt = asString(request.expiresAt).trim()
  if (expiresAt !== '') {
    const time = Date.parse(expiresAt)
    if (!Number.isFinite(time)) throw new WorkbenchError('INVALID_AUTHORIZATION', '到期时间不是合法日期。')
    if (time <= Date.now()) throw new WorkbenchError('INVALID_AUTHORIZATION', '到期时间必须晚于现在。')
  }
  const authorization = normalizeAuthorization({
    product,
    version: asString(request.version).trim(),
    basis,
    reference,
    scope: asString(request.scope).trim(),
    declaredAt: new Date().toISOString(),
    expiresAt,
  })
  if (authorization === null) throw new WorkbenchError('INVALID_AUTHORIZATION', '授权声明不完整。')
  const file = authorizationFilePath()
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(authorization, null, 2), 'utf8')
  state.authorization = authorization
  record(state, {
    op: 'authorize',
    tool: 'rea-workbench',
    ms: 0,
    ok: true,
    product: authorization.product,
    basis: authorization.basis,
  })
  return authorization
}

async function revokeAuthorization(state) {
  try {
    await rm(authorizationFilePath(), { force: true })
  } catch {
    /* 文件不存在时忽略 */
  }
  state.authorization = null
  record(state, { op: 'revoke-authorization', tool: 'rea-workbench', ms: 0, ok: true })
}

async function adoptOpenSession(ctx, state) {
  if (state.target !== null) return true
  const session = await callRea(ctx, state, 'binary_session', {})
  state.session = summarizeSession(session.data)
  if (state.session.open !== true) return false
  const overview = await callRea(ctx, state, 'binary_overview', {})
  state.overview = overview.data && typeof overview.data === 'object' ? overview.data : {}
  const subject = overview.envelope?.subject
  state.target = subject && typeof subject === 'object'
    ? {
      path: subject.local_path ?? null,
      sha256: subject.digest?.sha256 ?? null,
      format: subject.format ?? null,
      architecture: subject.architecture ?? null,
    }
    : { path: state.overview.document ?? null }
  state.procedures = null
  state.strings = null
  state.names = null
  state.segments = null
  return true
}

async function requireOpen(ctx, state) {
  if (state.target !== null) return
  if (await adoptOpenSession(ctx, state)) return
  throw new Error('还没有打开目标。请先选择文件并点击“打开目标”。')
}

function withMutation(state, operation) {
  const next = state.mutation.then(operation, operation)
  state.mutation = next.catch(() => {})
  return next
}

async function openTarget(ctx, state, request) {
  return withMutation(state, async () => {
    const path = await resolveInputPath(ctx, state, request.path)
    const format = asString(request.format) || 'auto'
    if (!FORMATS.has(format)) throw new Error(`不支持的格式：${format}`)
    const args = { path }
    // REA 6.7 的 open_binary 只接受无头部格式的显式 format；其他格式交给自动探测。
    if (format === 'raw-binary' || format === 'dos-com') args.format = format
    const provider = asString(request.provider).trim()
    if (provider !== '' && provider !== 'auto') args.provider_id = provider
    const architecture = asString(request.architecture).trim()
    if (architecture !== '') args.architecture = architecture
    const entryPoint = asString(request.entryPoint).trim()
    if (entryPoint !== '') args.entry_point = entryPoint
    if (format === 'raw-binary' && (architecture === '' || entryPoint === '')) {
      throw new Error('raw-binary 需要同时填写架构（如 x86_64）和入口地址（如 0x1000）')
    }

    const opened = await callRea(ctx, state, 'open_binary', args, { timeoutMs: 120_000 })
    const session = await callRea(ctx, state, 'binary_session', {})
    state.target = opened.data && typeof opened.data === 'object' ? opened.data : { path, format }
    state.session = summarizeSession(session.data)
    state.overview = null
    state.procedures = null
    state.strings = null
    state.names = null
    state.segments = null
    state.container = null
    state.deep = null
    return { target: state.target, session: state.session }
  })
}

async function closeTarget(ctx, state) {
  return withMutation(state, async () => {
    await callRea(ctx, state, 'close_binary', {}, { timeoutMs: 120_000 })
    state.target = null
    state.session = null
    state.overview = null
    state.procedures = null
    state.strings = null
    state.names = null
    state.segments = null
    state.container = null
    state.deep = null
    return { closed: true }
  })
}

function isContainerTarget(state) {
  if (state.container !== null) return true
  if (state.target === null) return false
  if (asString(state.target.kind) === 'archive') return true
  return CONTAINER_FORMATS.has(asString(state.target.format))
}

async function buildContainerView(ctx, state) {
  const summary = await callRea(ctx, state, 'inspect_artifact', { detail: 'summary' })
  const data = summary.data ?? {}
  const parent = asString(data.parent_evidence_id)
  const counts = {
    nodes: data.summary?.manifest?.node_count ?? null,
    occurrences: data.summary?.manifest?.occurrence_count ?? null,
    edges: data.summary?.manifest?.edge_count ?? null,
    files: data.summary?.observed_entry_kind_counts?.file ?? null,
  }
  let entries = []
  let entryTotal = counts.occurrences
  let truncated = false
  let entryError = null
  if (parent !== '') {
    try {
      const page = await callRea(ctx, state, 'inspect_analysis_view', {
        source: { kind: 'retained-evidence', evidence_id: parent },
        view: { kind: 'inventory', collection: 'occurrences', offset: 0, limit: 200 },
      })
      const items = Array.isArray(page.data?.items) ? page.data.items : []
      entryTotal = page.data?.coverage?.total ?? items.length
      truncated = items.length < Number(entryTotal ?? 0)
      entries = items.map((item) => ({
        path: asString(item.logical_path),
        kind: asString(item.entry_kind) || 'file',
        size: Number.isFinite(Number(item.declared_size)) ? Number(item.declared_size) : null,
        format: asString(item.artifact_format) || null,
        executable: item.executable === true,
      }))
    } catch (error) {
      // 某些包的 parent 证据不支持 occurrence 视图；容器概览仍应可用。
      entryError = messageOf(error).slice(0, 300)
    }
  }
  return {
    format: asString(state.target?.format) || null,
    path: asString(state.target?.path) || null,
    sha256: asString(state.target?.sha256) || null,
    counts,
    entries,
    entryTotal,
    truncated,
    entryError,
    evidenceId: summary.evidenceId ?? null,
    parentEvidenceId: parent || null,
    limitations: Array.isArray(summary.limitations) ? summary.limitations : [],
  }
}

async function getOverview(ctx, state, request) {
  await requireOpen(ctx, state)
  if (isContainerTarget(state)) {
    if (state.container !== null && request.refresh !== true) {
      return { overview: state.overview, target: state.target, container: state.container }
    }
    const container = await buildContainerView(ctx, state)
    state.container = container
    state.overview = {
      document: container.path === null ? null : basename(container.path),
      image_base: null,
      segments: [],
      segment_count: 0,
      procedure_count: 0,
      string_count: 0,
      entry_count: container.counts.occurrences ?? container.entries.length,
      file_count: container.counts.files ?? container.entries.filter((entry) => entry.kind === 'file').length,
      container: true,
      format: container.format,
    }
    return { overview: state.overview, target: state.target, container }
  }
  if (state.overview !== null && request.refresh !== true) {
    return { overview: state.overview, target: state.target }
  }
  const result = await callRea(ctx, state, 'binary_overview', {})
  state.overview = result.data && typeof result.data === 'object' ? result.data : {}
  return { overview: state.overview, target: state.target, evidenceId: result.evidenceId, limitations: result.limitations, limitationsZh: result.limitationsZh }
}

async function listProcedures(ctx, state, request) {
  await requireOpen(ctx, state)
  const query = asString(request.query).trim()
  const mode = asString(request.mode) === 'regex' ? 'regex' : 'literal'
  const offset = asInt(request.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const limit = asInt(request.limit, DEFAULT_LIMIT, 1, 500)
  let source = state.procedures
  let queryError = null
  if (query !== '') {
    try {
      const result = await callRea(ctx, state, 'search_procedures', {
        pattern: query,
        mode,
        case_sensitive: request.caseSensitive === true,
      })
      source = normalizeProcedures(result.data)
    } catch (error) {
      queryError = formatError(error)
      source = state.procedures ?? []
    }
  } else {
    if (source === null) {
      const result = await callRea(ctx, state, 'list_procedures', {})
      source = normalizeProcedures(result.data)
      state.procedures = source
    }
  }
  const page = pageSlice(source ?? [], offset, limit)
  return { ...page, query, mode, queryError, all: source?.length ?? 0 }
}

async function listStrings(ctx, state, request) {
  await requireOpen(ctx, state)
  const query = asString(request.query).trim()
  const mode = asString(request.mode) === 'regex' ? 'regex' : 'literal'
  const offset = asInt(request.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const limit = asInt(request.limit, DEFAULT_LIMIT, 1, 500)
  let source = state.strings
  let queryError = null
  if (query !== '') {
    try {
      const result = await callRea(ctx, state, 'search_strings', {
        pattern: query,
        mode,
        case_sensitive: request.caseSensitive === true,
      })
      source = normalizeStrings(result.data)
    } catch (error) {
      queryError = formatError(error)
      source = state.strings ?? []
    }
  } else {
    if (source === null) {
      const result = await callRea(ctx, state, 'list_strings', {})
      source = normalizeStrings(result.data)
      state.strings = source
    }
  }
  return { ...pageSlice(source ?? [], offset, limit), query, mode, queryError }
}

async function listSegments(ctx, state, request) {
  await requireOpen(ctx, state)
  if (state.segments !== null && request.refresh !== true) return { segments: state.segments }
  const result = await callRea(ctx, state, 'list_segments', {})
  state.segments = Array.isArray(result.data) ? result.data : (result.data?.segments ?? [])
  return { segments: state.segments, evidenceId: result.evidenceId }
}

async function listNames(ctx, state, request) {
  await requireOpen(ctx, state)
  if (state.names === null) {
    const result = await callRea(ctx, state, 'list_names', {})
    state.names = normalizeNames(result.data)
  }
  const query = asString(request.query).trim().toLowerCase()
  const scope = asString(request.scope) === 'external'
    ? 'external'
    : asString(request.scope) === 'local' ? 'local' : 'all'
  let source = query === ''
    ? state.names
    : state.names.filter((item) => item.name.toLowerCase().includes(query) || item.address.toLowerCase().includes(query))
  if (scope === 'external') source = source.filter((item) => item.address.startsWith('EXTERNAL:'))
  if (scope === 'local') source = source.filter((item) => !item.address.startsWith('EXTERNAL:'))
  const offset = asInt(request.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const limit = asInt(request.limit, DEFAULT_LIMIT, 1, 500)
  return { ...pageSlice(source, offset, limit), query, scope }
}

async function functionDetail(ctx, state, request) {
  await requireOpen(ctx, state)
  const procedure = asString(request.procedure).trim()
  if (procedure === '') throw new Error('procedure 不能为空')
  const info = await callRea(ctx, state, 'procedure_info', { procedure })
  const address = info.data && typeof info.data === 'object'
    ? asString(info.data.entrypoint ?? info.data.address ?? '')
    : ''
  // Ghidra 的提供器按 Program 串行处理函数请求；并发调用会互相取消，
  // 因此这里顺序执行，宁可多等一点，也不返回空的反编译结果。
  const jobs = [
    ['pseudo', () => callRea(ctx, state, 'procedure_pseudo_code', { procedure })],
    ['assembly', () => callRea(ctx, state, 'procedure_assembly', { procedure })],
    ['callers', () => callRea(ctx, state, 'procedure_callers', { procedure })],
    ['callees', () => callRea(ctx, state, 'procedure_callees', { procedure })],
    ['xrefs', address === '' ? null : () => callRea(ctx, state, 'xrefs', { address })],
  ]
  const settled = []
  for (const [key, run] of jobs) {
    if (run === null) {
      settled.push([key, { data: null, error: null }])
      continue
    }
    try {
      const result = await run()
      settled.push([key, { data: result.data, text: result.text, evidenceId: result.evidenceId, error: null }])
    } catch (error) {
      settled.push([key, { data: null, error: formatError(error) }])
    }
  }
  const detail = { procedure, address, info: info.data, infoError: null }
  for (const [key, value] of settled) {
    const field = key === 'pseudo' ? 'pseudocode' : key
    if (key === 'pseudo' || key === 'assembly') {
      const clipped = clipText(value.data)
      detail[field] = clipped.text
      detail[`${field}Truncated`] = clipped.truncated
      detail[`${field}Error`] = value.error
    } else {
      detail[field] = value.data
      detail[`${field}Error`] = value.error
    }
  }
  return detail
}

async function getXrefs(ctx, state, request) {
  await requireOpen(ctx, state)
  const address = asString(request.address).trim()
  if (address === '') throw new Error('address 不能为空')
  const result = await callRea(ctx, state, 'xrefs', { address })
  return { address, xrefs: result.data, evidenceId: result.evidenceId }
}

async function getGraph(ctx, state, request) {
  await requireOpen(ctx, state)
  const address = asString(request.address).trim()
  if (address === '') throw new Error('address 不能为空')
  const direction = asString(request.direction) === 'backward' ? 'backward' : 'forward'
  const result = await callRea(ctx, state, 'get_call_graph', { address, direction })
  const graph = result.data && typeof result.data === 'object' && result.data.graph
    ? result.data.graph
    : result.data
  const levels = graph && typeof graph === 'object' && !Array.isArray(graph)
    ? Object.keys(graph)
      .map((key) => ({ depth: Number(key), nodes: Array.isArray(graph[key]) ? graph[key] : [] }))
      .filter((level) => Number.isFinite(level.depth))
      .sort((a, b) => a.depth - b.depth)
    : []
  const nodeCount = levels.reduce((sum, level) => sum + level.nodes.length, 0)
  const edgeCount = levels.reduce((sum, level) => sum + level.nodes.reduce((n, node) => n + (Array.isArray(node.calls) ? node.calls.length : 0), 0), 0)
  return { address, direction, levels, nodeCount, edgeCount, evidenceId: result.evidenceId, limitations: result.limitations }
}

async function getBytes(ctx, state, request) {
  await requireOpen(ctx, state)
  const address = asString(request.address).trim()
  if (address === '') throw new Error('address 不能为空')
  const length = asInt(request.length, 256, 1, 4096)
  const result = await callRea(ctx, state, 'read_bytes', { address, length })
  return { address, length, data: result.data, evidenceId: result.evidenceId }
}

async function searchBytes(ctx, state, request) {
  await requireOpen(ctx, state)
  const pattern = asString(request.pattern).trim()
  if (pattern === '') throw new Error('pattern 不能为空')
  const args = { pattern, limit: asInt(request.limit, 200, 1, 1000) }
  const mask = asString(request.mask).trim()
  if (mask !== '') args.mask = mask
  const start = asString(request.start).trim()
  if (start !== '') args.start = start
  const end = asString(request.end).trim()
  if (end !== '') args.end = end
  const result = await callRea(ctx, state, 'search_bytes', args)
  return { pattern, data: result.data, evidenceId: result.evidenceId }
}

const RECIPES = {
  triage: { label: '快速分诊', keywords: [] },
  network: { label: '网络行为', keywords: ['http://', 'https://', 'socket', 'connect'] },
  persistence: { label: '持久化', keywords: ['CurrentVersion\\Run', 'RunOnce', 'schtasks', 'service'] },
  license: { label: '授权机制', keywords: ['license', 'activation', 'serial', 'trial'] },
  antidebug: { label: '反调试', keywords: ['IsDebuggerPresent', 'CheckRemoteDebuggerPresent', 'NtQueryInformationProcess', 'QueryPerformanceCounter'] },
}

async function runRecipe(ctx, state, request) {
  await requireOpen(ctx, state)
  if (isContainerTarget(state)) {
    throw new WorkbenchError('CONTAINER_TARGET', '容器目标不支持配方；请直接使用 Android / 平台工具。')
  }
  const id = asString(request.id).trim()
  const recipe = RECIPES[id]
  if (!recipe) throw new WorkbenchError('UNKNOWN_RECIPE', `未知配方：${id || '(空)'}`)
  const result = { op: 'recipe', id, label: recipe.label, summary: null, keywords: [], evidenceIds: [] }
  if (id === 'triage') {
    const overview = state.overview ?? (await getOverview(ctx, state, {})).overview
    result.summary = {
      format: state.target?.format ?? overview.format ?? null,
      procedures: overview.procedure_count ?? null,
      strings: overview.string_count ?? null,
      segments: overview.segment_count ?? null,
    }
    const procedures = await listProcedures(ctx, state, { limit: 200 })
    const items = Array.isArray(procedures.items) ? procedures.items : []
    const entry = items.find((item) => /^(entry|main|wwinmain|winmain|_start|dllmain)$/i.test(item.name ?? ''))
      ?? items.find((item) => item.external !== true && item.thunk !== true)
    if (entry) {
      const detail = await functionDetail(ctx, state, { procedure: entry.address })
      result.entry = {
        name: entry.name,
        address: entry.address,
        size: detail.info?.length ?? null,
        blocks: detail.info?.basicblock_count ?? null,
        evidenceId: detail.evidenceId ?? null,
      }
      if (detail.evidenceId) result.evidenceIds.push(detail.evidenceId)
    }
    return result
  }
  for (const keyword of recipe.keywords) {
    const group = { keyword, hits: [] }
    try {
      const strings = await listStrings(ctx, state, { query: keyword, limit: 5 })
      for (const item of (strings.items ?? []).slice(0, 2)) {
        const hit = { address: item.address, value: item.value, xrefs: [] }
        try {
          const refs = await getXrefs(ctx, state, { address: item.address })
          hit.xrefs = (Array.isArray(refs.xrefs) ? refs.xrefs : []).slice(0, 3)
        } catch {
          /* 单个字符串无引用时忽略 */
        }
        group.hits.push(hit)
      }
    } catch (error) {
      group.error = messageOf(error)
    }
    result.keywords.push(group)
  }
  return result
}

async function diffFunctions(ctx, state, request) {
  await requireOpen(ctx, state)
  const left = asString(request.left).trim()
  const right = asString(request.right).trim()
  if (left === '' || right === '') throw new WorkbenchError('INVALID_DIFF', '需要两个函数名或地址。')
  if (left === right) throw new WorkbenchError('INVALID_DIFF', '左右函数不能相同。')
  const a = await callRea(ctx, state, 'analyze_function', { procedure: left }, { timeoutMs: 120_000 })
  const b = await callRea(ctx, state, 'analyze_function', { procedure: right }, { timeoutMs: 120_000 })
  if (!a.evidenceId || !b.evidenceId) {
    throw new WorkbenchError('DIFF_EVIDENCE_MISSING', 'analyze_function 没有返回证据 ID，无法对比。')
  }
  const comparison = await callRea(ctx, state, 'compare_functions', {
    left: { kind: 'retained-evidence', evidence_id: a.evidenceId },
    right: { kind: 'retained-evidence', evidence_id: b.evidenceId },
  }, { timeoutMs: 120_000 })
  return {
    op: 'diff_functions',
    left,
    right,
    data: comparison.data,
    evidenceIds: [a.evidenceId, b.evidenceId, comparison.evidenceId].filter(Boolean),
    limitations: comparison.limitations,
  }
}

async function listUnknownsFor(ctx, state, request) {
  const args = {}
  for (const key of ['status', 'severity', 'domain', 'offset', 'limit']) {
    if (request[key] !== undefined && request[key] !== '') args[key] = request[key]
  }
  const result = await callRea(ctx, state, 'list_unknowns', args, { timeoutMs: 60_000 })
  return { op: 'unknowns', data: result.data, evidenceId: result.evidenceId, limitations: result.limitations, limitationsZh: result.limitationsZh }
}

async function recordUnknownFor(ctx, state, request) {
  const question = asString(request.question).trim()
  if (question === '') throw new WorkbenchError('INVALID_UNKNOWN', '问题不能为空。')
  const args = {
    question,
    severity: ['low', 'medium', 'high', 'critical'].includes(asString(request.severity)) ? asString(request.severity) : 'medium',
    domain: asString(request.domain).trim() || 'general',
    required_authority: 'analyst-inference',
    required_confidence: 'observed',
    required_environment: null,
    recommended_probes: [],
    relationships: [],
  }
  const result = await callRea(ctx, state, 'record_unknown', args, { timeoutMs: 60_000 })
  return { op: 'unknown_record', data: result.data, evidenceId: result.evidenceId }
}

function proxyDir() {
  const base = process.env.DSH_HOME && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  return join(base, 'rea-workbench', 'proxy')
}

function mitmBinary() {
  const candidates = process.platform === 'win32' ? ['mitmdump.exe', 'mitmdump'] : ['mitmdump']
  if (process.platform === 'win32') {
    const roots = []
    if (process.env.APPDATA) roots.push(join(process.env.APPDATA, 'Python'))
    if (process.env.LOCALAPPDATA) roots.push(join(process.env.LOCALAPPDATA, 'Programs', 'Python'))
    for (const root of roots) {
      try {
        for (const name of readdirSync(root)) {
          if (/^Python\d+/i.test(name)) candidates.push(join(root, name, 'Scripts', 'mitmdump.exe'))
        }
      } catch {
        /* directory may not exist */
      }
    }
  }
  for (const binary of candidates) {
    try {
      const result = spawnSync(binary, ['--version'], { stdio: 'ignore', timeout: 4000, windowsHide: true })
      if (result.status === 0) return binary
    } catch {
      /* try next */
    }
  }
  return null
}

function findFreePort(start = 8080) {
  return new Promise((resolve, reject) => {
    let port = start
    const attempt = () => {
      const server = createServer()
      server.once('error', () => {
        server.close()
        port += 1
        if (port > start + 40) reject(new Error('没有可用的本地端口'))
        else attempt()
      })
      server.listen(port, '127.0.0.1', () => {
        server.close(() => resolve(port))
      })
    }
    attempt()
  })
}

function proxyStatus(state) {
  const dir = proxyDir()
  const running = Boolean(state.proxy && state.proxy.child && state.proxy.child.exitCode === null)
  return {
    op: 'proxy_status',
    available: mitmBinary() !== null,
    running,
    port: running ? state.proxy.port : null,
    caPath: join(dir, 'mitmproxy-ca-cert.pem'),
    flowPath: state.proxy && state.proxy.flowPath ? state.proxy.flowPath : null,
    harPath: state.proxy && state.proxy.harPath ? state.proxy.harPath : null,
    hint: mitmBinary() === null ? '未安装 mitmproxy；先执行 pip install mitmproxy（仅本机使用）' : null,
  }
}

async function proxyStart(ctx, state, request) {
  if (!state.creative.enabled) {
    throw new WorkbenchError('CREATIVE_REQUIRED', '启动本地抓包代理属于系统操作。请先在工作台开启“创造模式”。')
  }
  if (request.confirm !== true) {
    throw new WorkbenchError('CONFIRM_REQUIRED', '启动本地抓包代理会在 127.0.0.1 上监听端口，执行前需要确认。')
  }
  const running = proxyStatus(state)
  if (running.running) return { ...running, started: false }
  const binary = mitmBinary()
  if (binary === null) {
    throw new WorkbenchError('PROXY_UNAVAILABLE', '未安装 mitmproxy。先执行 pip install mitmproxy，再重试。')
  }
  const dir = proxyDir()
  await mkdir(dir, { recursive: true })
  const port = await findFreePort(asInt(request.port, 8080, 1024, 65535))
  const flowPath = join(dir, `flows-${Date.now()}.mitmproxy`)
  const harPath = flowPath.replace(/\.mitmproxy$/, '.har')
  const child = spawn(binary, [
    '--listen-host', '127.0.0.1',
    '-p', String(port),
    '--set', `confdir=${dir}`,
    '--set', `hardump=${harPath}`,
    '-w', flowPath,
  ], { stdio: 'ignore', windowsHide: true })
  await new Promise((resolve) => setTimeout(resolve, 900))
  if (child.exitCode !== null) {
    throw new WorkbenchError('PROXY_START_FAILED', 'mitmdump 启动失败；请检查端口与安装。')
  }
  state.proxy = { child, port, dir, flowPath, harPath, startedAt: new Date().toISOString() }
  return { ...proxyStatus(state), started: true }
}

async function proxyStop(state, request) {
  if (request.confirm !== true) {
    throw new WorkbenchError('CONFIRM_REQUIRED', '停止抓包代理前需要确认。')
  }
  const proxy = state.proxy
  if (!proxy) return { op: 'proxy_stop', stopped: false, ...proxyStatus(state) }
  try { proxy.child.kill('SIGTERM') } catch { /* ignore */ }
  await new Promise((resolve) => setTimeout(resolve, 400))
  try { if (proxy.child.exitCode === null) proxy.child.kill('SIGKILL') } catch { /* ignore */ }
  if (proxy.harPath) {
    for (let i = 0; i < 15 && !existsSync(proxy.harPath); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
  }
  state.proxy = { ...proxy, child: null, stoppedAt: new Date().toISOString() }
  return { op: 'proxy_stop', stopped: true, ...proxyStatus(state) }
}

async function proxyCapture(ctx, state) {
  const harPath = state.proxy && state.proxy.harPath ? state.proxy.harPath : null
  if (harPath === null || !existsSync(harPath)) {
    throw new WorkbenchError('PROXY_HAR_PENDING', 'HAR 还没生成：先停止代理，等 mitmdump 退出并写完 HAR，再读取。')
  }
  const result = await callRea(ctx, state, 'inspect_web_network_capture', {
    capture_path: harPath,
    format: 'har',
    detail: 'summary',
  }, { timeoutMs: 120_000 })
  return {
    op: 'proxy_capture',
    flowPath: state.proxy.flowPath,
    harPath,
    data: result.data,
    evidenceId: result.evidenceId,
    limitations: result.limitations,
    limitationsZh: result.limitationsZh,
  }
}

async function getFunctionCfg(ctx, state, request) {
  await requireOpen(ctx, state)
  if (isContainerTarget(state)) {
    throw new WorkbenchError('CONTAINER_TARGET', '容器目标不支持函数 CFG；请先解包出可执行文件。')
  }
  const procedure = asString(request.procedure).trim()
  if (procedure === '') throw new WorkbenchError('INVALID_ARGS', '需要 procedure（函数名或地址）。')
  const result = await callRea(ctx, state, 'analyze_function', { procedure }, { timeoutMs: 120_000 })
  const data = result.data && typeof result.data === 'object' ? result.data : {}
  const info = data.procedure && typeof data.procedure === 'object' ? data.procedure : {}
  const blocks = Array.isArray(data.basic_blocks)
    ? data.basic_blocks
      .filter((block) => block && typeof block === 'object')
      .map((block) => ({
        start: asString(block.start),
        end: asString(block.end),
        successors: Array.isArray(block.successors) ? block.successors.filter((item) => typeof item === 'string') : [],
      }))
    : []
  return {
    op: 'cfg',
    procedure: asString(info.address) || procedure,
    name: asString(info.name),
    entry: asString(info.address) || procedure,
    blocks,
    evidenceId: result.evidenceId,
    limitations: result.limitations,
    limitationsZh: result.limitationsZh,
  }
}

async function analyzeBatch(ctx, state, request) {
  await requireOpen(ctx, state)
  const procedures = Array.isArray(request.procedures)
    ? request.procedures.map((item) => asString(item).trim()).filter((item) => item !== '').slice(0, 12)
    : []
  if (procedures.length === 0) throw new WorkbenchError('INVALID_BATCH', '需要至少一个函数。')
  const rows = []
  for (const procedure of procedures) {
    try {
      const detail = await functionDetail(ctx, state, { procedure })
      rows.push({
        procedure,
        ok: true,
        name: detail.info?.name ?? procedure,
        address: detail.info?.entrypoint ?? detail.address ?? null,
        size: detail.info?.length ?? null,
        blocks: detail.info?.basicblock_count ?? null,
        callers: Array.isArray(detail.callers) ? detail.callers.length : 0,
        callees: Array.isArray(detail.callees) ? detail.callees.length : 0,
        evidenceId: detail.evidenceId ?? null,
      })
    } catch (error) {
      rows.push({ procedure, ok: false, error: messageOf(error) })
    }
  }
  return { op: 'analyze_batch', rows }
}

function ensureDeep(state) {
  if (state.deep === null || typeof state.deep !== 'object') {
    state.deep = { analyzed: new Map(), startedAt: null }
  }
  return state.deep
}

async function ensureProcedures(ctx, state) {
  if (state.procedures === null) await listProcedures(ctx, state, { limit: 1 })
  return Array.isArray(state.procedures) ? state.procedures : []
}

async function deepCoverage(ctx, state) {
  await requireOpen(ctx, state)
  if (isContainerTarget(state)) {
    throw new WorkbenchError('CONTAINER_TARGET', '容器目标不支持深度覆盖；请先解包出可执行文件。')
  }
  const procedures = await ensureProcedures(ctx, state)
  const deep = ensureDeep(state)
  const local = procedures.filter((item) => item.external !== true)
  const analyzed = local.filter((item) => deep.analyzed.has(item.address)).length
  const next = local
    .filter((item) => !deep.analyzed.has(item.address))
    .slice(0, 12)
    .map((item) => ({ address: item.address, name: item.name }))
  return {
    op: 'coverage',
    total: procedures.length,
    local: local.length,
    external: procedures.length - local.length,
    analyzed,
    remaining: local.length - analyzed,
    next,
    startedAt: deep.startedAt,
  }
}

async function deepScan(ctx, state, request) {
  await requireOpen(ctx, state)
  if (isContainerTarget(state)) {
    throw new WorkbenchError('CONTAINER_TARGET', '容器目标不支持深度扫描；请先解包出可执行文件。')
  }
  const procedures = await ensureProcedures(ctx, state)
  const deep = ensureDeep(state)
  const includeExternal = request.includeExternal === true
  const limit = asInt(request.limit, 4, 1, 8)
  const pool = procedures.filter((item) => (includeExternal || item.external !== true) && !deep.analyzed.has(item.address))
  if (pool.length === 0) {
    const local = procedures.filter((item) => item.external !== true)
    return { op: 'deep_scan', rows: [], analyzed: local.length, total: local.length, remaining: 0, done: true }
  }
  const rows = []
  for (const item of pool.slice(0, limit)) {
    try {
      const result = await callRea(ctx, state, 'analyze_function', { procedure: item.address }, { timeoutMs: 120_000 })
      const data = result.data && typeof result.data === 'object' ? result.data : {}
      const info = data.procedure && typeof data.procedure === 'object'
        ? data.procedure
        : (data.info && typeof data.info === 'object' ? data.info : data)
      const body = info.body && typeof info.body === 'object' ? info.body : {}
      const row = {
        address: asString(info.entrypoint ?? info.address) || item.address,
        name: asString(info.name) || item.name,
        size: Number.isFinite(Number(info.length ?? info.size ?? body.total_bytes ?? body.span_bytes))
          ? Number(info.length ?? info.size ?? body.total_bytes ?? body.span_bytes)
          : null,
        blocks: Number.isFinite(Number(info.basicblock_count ?? info.basic_blocks))
          ? Number(info.basicblock_count ?? info.basic_blocks)
          : (Array.isArray(data.basic_blocks) ? data.basic_blocks.length : null),
        callers: Array.isArray(data.callers) ? data.callers.length : null,
        callees: Array.isArray(data.callees) ? data.callees.length : null,
        evidenceId: result.evidenceId ?? null,
        at: new Date().toISOString(),
      }
      deep.analyzed.set(item.address, row)
      rows.push({ ...row, ok: true })
    } catch (error) {
      rows.push({ address: item.address, name: item.name, ok: false, error: messageOf(error) })
    }
  }
  if (deep.startedAt === null) deep.startedAt = new Date().toISOString()
  const local = procedures.filter((item) => item.external !== true)
  const analyzed = local.filter((item) => deep.analyzed.has(item.address)).length
  return {
    op: 'deep_scan',
    rows,
    analyzed,
    total: local.length,
    remaining: Math.max(0, local.length - analyzed),
    done: analyzed >= local.length,
  }
}

async function deepRows(ctx, state, request) {
  const deep = ensureDeep(state)
  const query = asString(request.query).trim().toLowerCase()
  let rows = [...deep.analyzed.values()]
  if (query !== '') {
    rows = rows.filter((row) => String(row.name).toLowerCase().includes(query) || String(row.address).toLowerCase().includes(query))
  }
  rows.sort((a, b) => String(a.address).localeCompare(String(b.address)))
  const offset = asInt(request.offset, 0, 0, Number.MAX_SAFE_INTEGER)
  const limit = asInt(request.limit, 100, 1, 500)
  return { op: 'deep_rows', rows: rows.slice(offset, offset + limit), total: rows.length, offset, limit }
}

function sanitizeSymbol(value) {
  return String(value ?? '').replace(/[^A-Za-z0-9_$@?.]/g, '_')
}

async function annotatePlan(ctx, state, request) {
  await requireOpen(ctx, state)
  const prefix = asString(request.prefix)
  const limit = asInt(request.limit, 20, 1, 100)
  const procedures = await listProcedures(ctx, state, { limit: 500 })
  const items = (Array.isArray(procedures.items) ? procedures.items : [])
    .filter((item) => item.external !== true && item.thunk !== true)
    .slice(0, limit)
    .map((item) => {
      const base = sanitizeSymbol(item.name || `sub_${asString(item.address).replace(/^0x/, '')}`)
      return { address: item.address, current: item.name ?? null, proposed: `${prefix}${base}` }
    })
  return { op: 'annotate_plan', prefix, items, total: items.length }
}

async function annotateApply(ctx, state, request) {
  if (state.creative.enabled !== true) {
    throw new WorkbenchError('CREATIVE_REQUIRED', '批量改名是写操作：请先在 REA 工作台开启创造模式。')
  }
  if (request.confirm !== true) {
    throw new WorkbenchError('CONFIRM_REQUIRED', '批量改名需要 confirm:true 明确确认。')
  }
  const items = Array.isArray(request.items) ? request.items.slice(0, 100) : []
  if (items.length === 0) throw new WorkbenchError('INVALID_ANNOTATION', '没有要应用的改名项。')
  const names = {}
  for (const item of items) {
    const address = asString(item?.address).trim()
    const name = asString(item?.proposed).trim()
    if (!/^0x[0-9a-fA-F]+$/.test(address) || name === '') {
      throw new WorkbenchError('INVALID_ANNOTATION', '改名项需要 0x 地址和 proposed 名称。')
    }
    names[address] = name
  }
  const result = await callRea(ctx, state, 'set_addresses_names', { names }, { timeoutMs: 120_000 })
  return { op: 'annotate_apply', applied: Object.keys(names).length, data: result.data, evidenceId: result.evidenceId }
}

function buildReport(state, request) {
  const overview = state.overview ?? {}
  const target = state.target ?? {}
  const segments = Array.isArray(overview.segments) ? overview.segments : (state.segments ?? [])
  const procedures = state.procedures ?? []
  const strings = state.strings ?? []
  const notes = asString(request.notes).trim()
  const includeFunctions = request.includeFunctions !== false
  const includeStrings = request.includeStrings !== false
  const template = ['default', 'vuln', 'license', 'feature', 'diff', 'malware'].includes(asString(request.template))
    ? asString(request.template)
    : 'default'
  const templateSuffix = {
    default: '',
    vuln: ' — 漏洞评估',
    license: ' — 授权机制',
    feature: ' — 功能追踪',
    diff: ' — 版本差异',
    malware: ' — 恶意样本',
  }[template]
  const lines = []
  lines.push(`# REA 逆向分析报告 — ${target.path ? basename(target.path) : (overview.document ?? '未命名目标')}${templateSuffix}`)
  lines.push('')
  lines.push(`- 生成时间：${new Date().toISOString()}`)
  if (template !== 'default') lines.push(`- 报告模板：${template}`)
  if (target.path) lines.push(`- 目标路径：\`${target.path}\``)
  if (target.sha256 ?? overview.sha256) lines.push(`- SHA-256：\`${target.sha256 ?? overview.sha256}\``)
  if (target.format ?? overview.format) lines.push(`- 格式：${target.format ?? overview.format}`)
  if (target.architecture ?? overview.architecture) lines.push(`- 架构：${target.architecture ?? overview.architecture}`)
  if (overview.document) lines.push(`- REA 文档：${overview.document}`)
  if (overview.image_base) lines.push(`- 镜像基址：${overview.image_base}`)
  if (state.session?.provider) lines.push(`- 分析提供器：${state.session.providerName ?? state.session.provider}`)
  lines.push('')
  lines.push('## 概览')
  lines.push('')
  lines.push(`- 函数数量：${overview.procedure_count ?? procedures.length}`)
  lines.push(`- 字符串数量：${overview.string_count ?? strings.length}`)
  lines.push(`- 段数量：${overview.segment_count ?? segments.length}`)
  lines.push('')
  if (template !== 'default') {
    const templates = {
      vuln: [
        '## 风险与影响', '',
        '- 待补充：结合函数/字符串证据评估触发条件、影响范围与利用前提。', '',
        '## 修复建议', '',
        '- 待补充：给出可落地的缓解/修复方向，并标注证据。', '',
      ],
      license: [
        '## 授权机制', '',
        '- 待补充：许可证读取位置、校验函数、加密/签名、在线/离线与失败路径（配合 rea-license-analysis）。', '',
        '## 检测点', '',
        '- 待补充：可用于识别篡改/绕过的特征与行为。', '',
      ],
      feature: [
        '## 功能追踪', '',
        '- 待补充：入口 → 调用链 → 数据结构 → 状态变化（配合 rea-feature-trace）。', '',
      ],
      diff: [
        '## 版本差异', '',
        '- 待补充：新增/删除/修改清单与影响面；静态差异不等于因果。', '',
      ],
      malware: [
        '## 行为与 IOC', '',
        '- 待补充：持久化、网络、文件、进程行为与可检测指标（配合 rea-triage / rea-detection-rules）。', '',
      ],
    }
    lines.push(...templates[template])
  }
  if (segments.length > 0) {
    lines.push('## 内存段')
    lines.push('')
    lines.push('| 名称 | 起始 | 结束 | 长度 | 权限 |')
    lines.push('| --- | --- | --- | ---: | --- |')
    for (const segment of segments.slice(0, 60)) {
      const permissions = segment.permissions ?? segment.flags ?? ''
      lines.push(`| ${segment.name ?? ''} | ${segment.start ?? ''} | ${segment.end ?? ''} | ${segment.length ?? ''} | ${Array.isArray(permissions) ? permissions.join('') : permissions} |`)
    }
    lines.push('')
  }
  if (includeFunctions && procedures.length > 0) {
    lines.push('## 函数（前 80 个）')
    lines.push('')
    lines.push('| 地址 | 名称 | 类型 |')
    lines.push('| --- | --- | --- |')
    for (const procedure of procedures.slice(0, 80)) {
      const kind = procedure.external ? '外部' : procedure.thunk ? 'thunk' : '本地'
      lines.push(`| \`${procedure.address}\` | ${procedure.name} | ${kind} |`)
    }
    if (procedures.length > 80) lines.push(`\n> 其余 ${procedures.length - 80} 个函数未写入报告。`)
    lines.push('')
  }
  if (includeStrings && strings.length > 0) {
    lines.push('## 字符串（前 60 条）')
    lines.push('')
    lines.push('| 地址 | 编码 | 长度 | 值 |')
    lines.push('| --- | --- | ---: | --- |')
    for (const item of strings.slice(0, 60)) {
      const value = item.value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
      lines.push(`| \`${item.address}\` | ${item.encoding || ''} | ${item.byteLength ?? ''} | ${value} |`)
    }
    if (strings.length > 60) lines.push(`\n> 其余 ${strings.length - 60} 条字符串未写入报告。`)
    lines.push('')
  }
  if (notes !== '') {
    lines.push('## 分析备注')
    lines.push('')
    lines.push(notes)
    lines.push('')
  }
  if (state.deep && state.deep.analyzed instanceof Map && state.deep.analyzed.size > 0) {
    const local = Array.isArray(state.procedures) ? state.procedures.filter((item) => item.external !== true).length : null
    lines.push('## 深度覆盖')
    lines.push('')
    lines.push(`- 已分析函数：${state.deep.analyzed.size}${local === null ? '' : ` / ${local}`}`)
    if (local !== null) lines.push(`- 未分析：${Math.max(0, local - state.deep.analyzed.size)}`)
    if (state.deep.startedAt) lines.push(`- 开始时间：${state.deep.startedAt}`)
    lines.push('')
  }
  const ledger = state.log
    .filter((entry) => typeof entry.tool === 'string' && entry.tool.startsWith('mcp__rea__')
      && (entry.evidenceId || (Array.isArray(entry.limitations) && entry.limitations.length > 0) || (Array.isArray(entry.unknowns) && entry.unknowns.length > 0)))
    .slice(-30)
  if (ledger.length > 0) {
    lines.push('## 证据台账（最近 30 条）')
    lines.push('')
    lines.push('| 时间 | 工具 | 证据 ID | 限制 | 未解项 |')
    lines.push('| --- | --- | --- | ---: | ---: |')
    for (const entry of ledger) {
      lines.push(`| ${entry.at ?? ''} | \`${entry.tool}\` | ${entry.evidenceId ? `\`${entry.evidenceId}\`` : '—'} | ${Array.isArray(entry.limitations) ? entry.limitations.length : 0} | ${Array.isArray(entry.unknowns) ? entry.unknowns.length : 0} |`)
    }
    lines.push('')
    const unknownLines = ledger
      .flatMap((entry) => (Array.isArray(entry.unknowns) ? entry.unknowns : []).map((item) => `- ${item.id ? `\`${item.id}\` ` : ''}${item.question ?? ''}`))
      .filter((line) => line.trim() !== '-')
    if (unknownLines.length > 0) {
      lines.push('### 未解问题')
      lines.push('')
      lines.push(...unknownLines.slice(0, 40))
      lines.push('')
    }
  }
  lines.push('## 证据与限制')
  lines.push('')
  lines.push('- 本报告由 REA 逆向分析工作台根据当前会话的 REA 结果生成。')
  lines.push('- 函数、字符串与段的数量来自 REA 提供器的清单；未定义数据、间接调用和未解析引用仍是未知。')
  lines.push('- 反编译文本是提供器伪代码，不是原始源码；不同提供器的文本不可互相等价。')
  lines.push('')
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const stem = target.path ? basename(target.path).replace(/[^A-Za-z0-9._-]+/g, '_') : 'target'
  return { markdown: lines.join('\n'), filename: `rea-report-${template === 'default' ? '' : `${template}-`}${stem}-${stamp}.md` }
}

function sortEntries(entries) {
  entries.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1
    return a.name.localeCompare(b.name)
  })
  return entries
}

async function browseNative(path) {
  const resolved = resolvePath(path)
  const info = await fsStat(resolved)
  if (info.isFile()) {
    return { path: resolved, parent: dirname(resolved), entries: [], selectedFile: true }
  }
  if (!info.isDirectory()) throw new Error(`不是目录或普通文件：${path}`)
  const dirents = await readdir(resolved, { withFileTypes: true })
  const entries = []
  for (const dirent of dirents) {
    const full = join(resolved, dirent.name)
    let size = null
    if (!dirent.isDirectory()) {
      try { size = (await fsStat(full)).size } catch { size = null }
    }
    entries.push({
      name: dirent.name,
      type: dirent.isDirectory() ? 'directory' : dirent.isFile() ? 'file' : 'other',
      size,
      path: full,
    })
  }
  return { path: resolved, parent: dirname(resolved), entries: sortEntries(entries), selectedFile: false }
}

async function browse(ctx, state, request) {
  const raw = asString(request.path).trim()
  let path = raw === '' ? defaultBrowsePath(ctx, state) : await resolveInputPath(ctx, state, raw)
  if (!(await pathExists(path))) path = homedir()
  const fs = ctx.get('fs')
  if (fs !== undefined) {
    try {
      const target = await fs.resolve(path)
      const info = await fs.stat(target)
      if (info === undefined) throw new Error(`路径不存在：${path}`)
      const resolved = fs.processPath(target)
      if (info.type === 'file') {
        return { path: resolved, parent: dirname(resolved), entries: [], selectedFile: true }
      }
      if (info.type !== 'directory') throw new Error(`不是目录或普通文件：${path}`)
      const entries = await fs.listDir(target)
      const mapped = entries.map((entry) => ({
        name: entry.name,
        type: entry.type,
        size: entry.size ?? null,
        path: fs.processPath(entry.target),
      }))
      return { path: resolved, parent: dirname(resolved), entries: sortEntries(mapped), selectedFile: false }
    } catch (error) {
      // fs 服务会因某个受保护子项而整体拒绝；文件浏览器改用宿主 readdir 继续。
      if (!/permission denied|拒绝访问|EACCES|EPERM/i.test(messageOf(error))) throw error
    }
  }
  try {
    return await browseNative(path)
  } catch (error) {
    throw new Error(`无法读取目录 ${path}：${messageOf(error)}`)
  }
}

async function handle(ctx, state, request, caller = 'ui') {
  const op = asString(request.op)
  if (NATIVE_ONLY_OPS.has(op) && isContainerTarget(state)) {
    throw new WorkbenchError(
      'CONTAINER_TARGET',
      '这是容器目标（APK/ZIP/…），原生函数/字符串/调用图不适用。请看概览里的容器清单，或使用物品栏里的 Android/平台工具；要分析内部 .so，先解包再单独打开。',
    )
  }
  if (op === '' || op === 'status') {
    const session = await callRea(ctx, state, 'binary_session', {})
    state.session = summarizeSession(session.data)
    return {
      op: 'status',
      status: state.session,
      target: state.target,
      creative: { ...state.creative },
      capabilities: Array.isArray(session.data?.capabilities) ? session.data.capabilities.map((item) => ({ id: item.provider?.id, name: item.provider?.name, version: item.provider?.version ?? null })) : [],
    }
  }
  if (op === 'modes') {
    const presets = ctx.get('agentPresets')
    if (!presets || typeof presets.list !== 'function') throw new Error('agentPresets 服务不可用（当前 Harness 没有安装 Agent 预设注册表）')
    const list = await presets.list()
    return { op: 'modes', presets: list }
  }
  if (op === 'ledger') {
    const tool = asString(request.tool).trim()
    const onlyEvidence = request.evidenceOnly === true
    const offset = asInt(request.offset, 0, 0, Number.MAX_SAFE_INTEGER)
    const limit = asInt(request.limit, 100, 1, 500)
    let entries = state.log.filter((entry) => typeof entry.tool === 'string' && entry.tool.startsWith('mcp__rea__'))
    if (tool !== '') entries = entries.filter((entry) => entry.tool.includes(tool) || asString(entry.op).includes(tool))
    if (onlyEvidence) {
      entries = entries.filter((entry) =>
        entry.evidenceId
        || (Array.isArray(entry.limitations) && entry.limitations.length > 0)
        || (Array.isArray(entry.unknowns) && entry.unknowns.length > 0))
    }
    entries = entries.slice().reverse()
    const viewable = entries.map((entry) => {
      const op = asString(entry.op)
      const viewId = asString(entry.parentEvidenceId) || asString(entry.evidenceId)
      const canView = EVIDENCE_VIEW_PARENTS.has(op) && viewId !== ''
      return { ...entry, viewableEvidence: canView, viewEvidenceId: canView ? viewId : null }
    })
    return { op: 'ledger', entries: viewable.slice(offset, offset + limit), total: viewable.length, offset, limit }
  }
  if (op === 'readiness') {
    const notes = []
    if (process.platform === 'win32') {
      notes.push('Windows：Hopper 不受支持；Ghidra/IDA/Kuna 的可用性取决于本机配置，APK/JS/.NET 不需要原生提供器。')
    }
    if (isContainerTarget(state)) {
      notes.push('当前是容器目标：请走 inspect_artifact / Android / 平台工具，原生函数视图不适用。')
    }
    let session = null
    let sessionError = null
    try {
      const result = await callRea(ctx, state, 'binary_session', {}, { timeoutMs: 60_000 })
      session = result.data
    } catch (error) {
      sessionError = messageOf(error)
    }
    const availability = session && typeof session === 'object' && session.tool_availability !== undefined
      ? session.tool_availability
      : null
    if (request.full === true) {
      return {
        op: 'readiness',
        platform: process.platform,
        target: targetSnapshot(state),
        session,
        sessionError,
        toolAvailability: availability,
        notes,
      }
    }
    const binding = session && typeof session === 'object' ? session.analysis_provider_binding : null
    const candidates = Array.isArray(session?.analysis_provider_candidates)
      ? session.analysis_provider_candidates.slice(0, 8).map((candidate) => ({
        provider: candidate?.provider?.id ?? null,
        status: candidate?.availability?.status ?? null,
        reason: candidate?.availability?.reason ?? null,
        targetSupport: candidate?.target_support?.status ?? null,
        targetCode: candidate?.target_support?.code ?? null,
      }))
      : []
    const unavailable = []
    let availableOperations = 0
    let totalOperations = 0
    if (Array.isArray(session?.tool_availability)) {
      for (const item of session.tool_availability) {
        const names = Array.isArray(item?.names) ? item.names : []
        totalOperations += names.length
        if (item?.available === true) {
          availableOperations += names.length
          continue
        }
        unavailable.push({
          names: names.slice(0, 8),
          count: names.length,
          code: typeof item?.reason === 'string' ? item.reason : null,
          remediation: typeof item?.remediation === 'string' ? item.remediation : null,
        })
      }
    } else {
      for (const capability of Array.isArray(session?.capabilities) ? session.capabilities : []) {
        for (const group of Array.isArray(capability?.groups) ? capability.groups : []) {
          const operations = Array.isArray(group?.operations) ? group.operations : []
          totalOperations += operations.length
          if (group?.available === true) {
            availableOperations += operations.length
            continue
          }
          unavailable.push({
            names: operations.slice(0, 8),
            count: operations.length,
            code: group?.availability_code ?? null,
            reason: group?.reason ?? null,
            remediation: group?.remediation ?? null,
          })
        }
      }
    }
    return {
      op: 'readiness',
      platform: process.platform,
      target: targetSnapshot(state),
      open: session?.open ?? null,
      cleanupPending: session?.cleanup_pending ?? null,
      provider: binding?.provider ?? null,
      candidates,
      toolAvailability: {
        availableOperations,
        totalOperations,
        unavailable: unavailable.slice(0, 40),
        unavailableTotal: unavailable.length,
      },
      sessionError,
      notes,
    }
  }
  if (op === 'recipe') {
    return { op: 'recipe', ...(await runRecipe(ctx, state, request)) }
  }
  if (op === 'diff_functions') {
    return { op: 'diff_functions', ...(await diffFunctions(ctx, state, request)) }
  }
  if (op === 'unknowns') {
    return { op: 'unknowns', ...(await listUnknownsFor(ctx, state, request)) }
  }
  if (op === 'unknown_record') {
    return { op: 'unknown_record', ...(await recordUnknownFor(ctx, state, request)) }
  }
  if (op === 'analyze_batch') {
    return { op: 'analyze_batch', ...(await analyzeBatch(ctx, state, request)) }
  }
  if (op === 'cfg') {
    return { op: 'cfg', ...(await getFunctionCfg(ctx, state, request)) }
  }
  if (op === 'proxy_status') {
    return proxyStatus(state)
  }
  if (op === 'proxy_start') {
    return await proxyStart(ctx, state, request)
  }
  if (op === 'proxy_stop') {
    return await proxyStop(state, request)
  }
  if (op === 'proxy_capture') {
    return await proxyCapture(ctx, state)
  }
  if (op === 'coverage') {
    return { op: 'coverage', ...(await deepCoverage(ctx, state)) }
  }
  if (op === 'deep_scan') {
    return { op: 'deep_scan', ...(await deepScan(ctx, state, request)) }
  }
  if (op === 'deep_rows') {
    return { op: 'deep_rows', ...(await deepRows(ctx, state, request)) }
  }
  if (op === 'annotate_plan') {
    return { op: 'annotate_plan', ...(await annotatePlan(ctx, state, request)) }
  }
  if (op === 'annotate_apply') {
    return { op: 'annotate_apply', ...(await annotateApply(ctx, state, request)) }
  }
  if (op === 'evidence_view') {
    const evidenceId = asString(request.evidenceId).trim()
    if (!/^ev_[a-f0-9]{64}$/.test(evidenceId)) {
      throw new WorkbenchError('INVALID_EVIDENCE', '需要有效的证据 ID（ev_…）。')
    }
    const known = state.log.find((entry) => entry.evidenceId === evidenceId)
    if (known && !EVIDENCE_VIEW_PARENTS.has(asString(known.op))) {
      throw new WorkbenchError(
        'UNSUPPORTED_EVIDENCE_VIEW',
        `该证据来自 ${known.op}，它本身不是可再展开的父证据。请对 inspect_artifact / analyze_function / Android 包 / WASM / 托管程序集等结果使用“查看父证据”。`,
      )
    }
    const view = request.view && typeof request.view === 'object' ? request.view : { kind: 'summary' }
    try {
      const result = await callRea(ctx, state, 'inspect_analysis_view', {
        source: { kind: 'retained-evidence', evidence_id: evidenceId },
        view,
      }, { timeoutMs: 60_000 })
      return {
        op: 'evidence_view',
        evidenceId,
        view,
        data: result.data,
        limitations: result.limitations,
        limitationsZh: result.limitationsZh,
      }
    } catch (error) {
      const message = messageOf(error)
      if (/does not support analysis views|unsupported_target/i.test(message)) {
        throw new WorkbenchError(
          'UNSUPPORTED_EVIDENCE_VIEW',
          '这条证据来自视图本身（或不受支持的父证据），不能再次展开。请对产生它的 inspect_artifact / analyze_function / inspect_android_package / WASM / 托管程序集等结果使用“查看父证据”。',
        )
      }
      throw error
    }
  }
  if (op === 'creative') {
    // 授权类动作只允许界面发起：模型工具不能替用户打开创造模式。
    if (caller !== 'ui') throw new WorkbenchError('USER_ONLY', '创造模式只能由用户在界面中开启或关闭。')
    return { op: 'creative', creative: setCreative(state, request.enabled === true) }
  }
  if (op === 'authorization') {
    return { op: 'authorization', ...(await authorizationView(state)) }
  }
  if (op === 'authorize') {
    // 授权声明是用户的动作：模型不能替用户“自称已授权”。
    if (caller !== 'ui') throw new WorkbenchError('USER_ONLY', '授权范围声明只能由用户在工作台里填写。')
    const authorization = await declareAuthorization(state, request)
    return { op: 'authorize', authorization, active: authorizationActive(authorization), path: authorizationFilePath() }
  }
  if (op === 'revoke-authorization') {
    if (caller !== 'ui') throw new WorkbenchError('USER_ONLY', '授权范围声明只能由用户在工作台里撤销。')
    await revokeAuthorization(state)
    return { op: 'revoke-authorization', authorization: null, active: false, path: authorizationFilePath() }
  }
  if (op === 'catalog') {
    return { op: 'catalog', ...(await catalogView(ctx, state, request)) }
  }
  if (op === 'tool_schema') {
    return { op: 'tool_schema', ...(await toolSchema(ctx, state, request)) }
  }
  if (op === 'invoke') {
    return { op: 'invoke', ...(await invokeTool(ctx, state, request, caller)) }
  }
  if (op === 'open') {
    const result = await openTarget(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'close') {
    const result = await closeTarget(ctx, state)
    return { op, ...result }
  }
  if (op === 'overview') {
    const result = await getOverview(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'procedures') {
    const result = await listProcedures(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'strings') {
    const result = await listStrings(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'segments') {
    const result = await listSegments(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'names') {
    const result = await listNames(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'function_detail') {
    const result = await functionDetail(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'xrefs') {
    const result = await getXrefs(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'graph') {
    const result = await getGraph(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'bytes') {
    const result = await getBytes(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'search_bytes') {
    const result = await searchBytes(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'report') {
    await requireOpen(ctx, state)
    if (state.overview === null) {
      const result = await callRea(ctx, state, 'binary_overview', {})
      state.overview = result.data && typeof result.data === 'object' ? result.data : {}
    }
    if (request.includeFunctions !== false && state.procedures === null) {
      try {
        const result = await callRea(ctx, state, 'list_procedures', {})
        state.procedures = normalizeProcedures(result.data)
      } catch {
        state.procedures = []
      }
    }
    if (request.includeStrings !== false && state.strings === null) {
      try {
        const result = await callRea(ctx, state, 'list_strings', {})
        state.strings = normalizeStrings(result.data)
      } catch {
        state.strings = []
      }
    }
    return { op, ...buildReport(state, request) }
  }
  if (op === 'browse') {
    const result = await browse(ctx, state, request)
    return { op, ...result }
  }
  if (op === 'activity') {
    return { op, entries: state.log.slice(-100) }
  }
  if (op === 'export_evidence') {
    await requireOpen(ctx, state)
    const path = asString(request.path).trim()
    if (path === '') throw new Error('证据包路径不能为空')
    const args = { path }
    if (request.overwrite === true) args.overwrite = true
    const result = await callRea(ctx, state, 'export_evidence_bundle', args, { timeoutMs: 120_000 })
    return { op, data: result.data, evidenceId: result.evidenceId }
  }
  throw new Error(`未知操作：${op}`)
}

function toolDefinition(ctx, state) {
  return {
    name: 'rea_workbench',
    description:
      'REA 逆向分析工作台：用一个动作入口完成打开目标、概览、函数检索、反编译、字符串、交叉引用、调用图、字节读取、报告生成和关闭目标；catalog 列出全部 REA 工具，invoke 可调用其中任意一个，mode 返回创造模式状态。path 可以是绝对路径、相对路径或 PATH 中的文件名；相对路径会依次在当前目标目录、工作区、当前目录、HOME 和 PATH 中查找。只读工具随时可用；写操作（改名/注释/书签/证据导入）与系统操作（调试器/浏览器/设备/落盘）只有在用户于界面开启“创造模式”后才可用，且 invoke 必须显式 confirm:true——创造模式本身只能由用户在界面开启，模型不能开启。需要更细的 REA 能力时优先用 catalog + invoke，而不是逐个猜测 mcp__rea__* 工具名。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'open', 'overview', 'procedures', 'strings', 'function', 'cfg', 'xrefs', 'call_graph', 'segments', 'names', 'bytes', 'search_bytes', 'report', 'close', 'mode', 'modes', 'ledger', 'readiness', 'evidence_view', 'recipe', 'diff_functions', 'unknowns', 'unknown_record', 'analyze_batch', 'coverage', 'deep_scan', 'deep_rows', 'proxy_start', 'proxy_status', 'proxy_stop', 'proxy_capture', 'annotate_plan', 'annotate_apply', 'authorization', 'catalog', 'invoke'],
          description: '要执行的分析动作。catalog 列出 REA 工具目录；invoke 调用目录中的某个工具；mode 读取创造模式状态；modes 列出 Harness 已注册的 Agent 模式（含挂载失败诊断）；ledger 读取本次会话的证据台账（证据 ID、限制、未解项）；readiness 读取 REA 会话/提供器/工具可用性；evidence_view 用证据 ID 查看父证据视图（默认 summary）；recipe 跑内置分析配方；diff_functions 对比两个函数；cfg 取单个函数的基本块与后继边（用于 CFG 视图）；unknowns/unknown_record 未解问题；analyze_batch 批量函数分析；coverage 读取深度覆盖进度；deep_scan 扫描下一批函数并记录证据；deep_rows 读取已扫描函数表；proxy_start/proxy_status/proxy_stop/proxy_capture 管理本机 mitmproxy 抓包代理（需要创造模式 + 确认，仅监听 127.0.0.1）；annotate_plan/annotate_apply 批量改名计划与应用（写操作需要创造模式）；authorization 读取用户在工作台填写的授权范围声明（补丁流程用）。',
        },
        path: { type: 'string', description: 'open 动作的目标文件路径；支持绝对路径、相对路径或 PATH 中的文件名。' },
        format: { type: 'string', description: 'open 动作的格式；默认 auto。raw-binary 需要同时提供 architecture 和 entry_point。' },
        provider: { type: 'string', description: 'open 动作的分析提供器 id；默认 auto。' },
        architecture: { type: 'string', description: 'raw-binary 的架构，例如 x86_64。' },
        entry_point: { type: 'string', description: 'raw-binary 的入口地址，例如 0x1000。' },
        query: { type: 'string', description: 'procedures / strings / names 的检索词。' },
        procedure: { type: 'string', description: 'function 动作的函数名或地址。' },
        address: { type: 'string', description: 'xrefs / call_graph / bytes 的地址。' },
        direction: { type: 'string', enum: ['forward', 'backward'], description: 'call_graph 的遍历方向。' },
        offset: { type: 'integer', minimum: 0, description: '分页偏移。' },
        limit: { type: 'integer', minimum: 1, maximum: 500, description: '分页大小。' },
        length: { type: 'integer', minimum: 1, maximum: 4096, description: 'bytes 动作读取的字节数。' },
        pattern: { type: 'string', description: 'search_bytes 的十六进制模式，例如 48 8B ?? 89。' },
        mask: { type: 'string', description: 'search_bytes 的可选等长十六进制掩码。' },
        notes: { type: 'string', description: 'report 动作写入的分析备注。' },
        include_functions: { type: 'boolean', description: 'report 是否包含函数清单。' },
        include_strings: { type: 'boolean', description: 'report 是否包含字符串清单。' },
        tool: { type: 'string', description: 'invoke 动作的 REA 工具名，取自 catalog 的 tools[].name，例如 analyze_function；ledger 动作可按工具名过滤。' },
        arguments: { type: 'object', additionalProperties: true, description: 'invoke 动作传给该工具的参数对象，字段含义见 catalog 中该工具的说明。' },
        confirm: { type: 'boolean', description: 'invoke 写操作/系统操作时必须为 true，表示已确认副作用。' },
        refresh: { type: 'boolean', description: 'catalog 动作是否强制刷新工具目录。' },
        evidenceId: { type: 'string', description: 'evidence_view 动作的父证据 ID（ev_…）。' },
        view: { type: 'object', additionalProperties: true, description: 'evidence_view 动作的视图，默认 { kind: "summary" }；例如 { kind: "page", collection: "modules", offset: 0, limit: 50 }。' },
        evidenceOnly: { type: 'boolean', description: 'ledger 动作是否只返回带证据 ID/限制/未解项的条目。' },
        full: { type: 'boolean', description: 'readiness 动作是否返回完整的 binary_session 原始结果；默认返回精简摘要。' },
        recipeId: { type: 'string', enum: ['triage', 'network', 'persistence', 'license', 'antidebug'], description: 'recipe 动作的配方 id。' },
        left: { type: 'string', description: 'diff_functions 左侧函数名或地址。' },
        right: { type: 'string', description: 'diff_functions 右侧函数名或地址。' },
        question: { type: 'string', description: 'unknown_record 的未解问题描述。' },
        severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'], description: 'unknown_record 的严重级别。' },
        domain: { type: 'string', description: 'unknown_record 的领域标签。' },
        procedures: { type: 'array', items: { type: 'string' }, description: 'analyze_batch 要分析的函数名/地址列表（最多 12 个）。' },
        includeExternal: { type: 'boolean', description: 'deep_scan 是否也分析外部函数（默认只分析本地函数）。' },
        port: { type: 'integer', minimum: 1024, maximum: 65535, description: 'proxy_start 的本地监听端口（默认 8080，只绑 127.0.0.1）。' },
        prefix: { type: 'string', description: 'annotate_plan 的命名前缀。' },
        items: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'annotate_apply 的改名项（address + proposed）。' },
        template: { type: 'string', enum: ['default', 'vuln', 'license', 'feature', 'diff', 'malware'], description: 'report 的报告模板。' },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render(_args, value) {
        return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args) {
      const action = asString(args?.action)
      try {
        let result
        if (action === 'status') result = await handle(ctx, state, { op: 'status' })
        else if (action === 'open') result = await handle(ctx, state, { op: 'open', path: args.path, format: args.format, provider: args.provider, architecture: args.architecture, entryPoint: args.entry_point })
        else if (action === 'overview') result = await handle(ctx, state, { op: 'overview' })
        else if (action === 'procedures') result = await handle(ctx, state, { op: 'procedures', query: args.query, offset: args.offset, limit: args.limit })
        else if (action === 'strings') result = await handle(ctx, state, { op: 'strings', query: args.query, offset: args.offset, limit: args.limit })
        else if (action === 'function') result = await handle(ctx, state, { op: 'function_detail', procedure: args.procedure })
        else if (action === 'xrefs') result = await handle(ctx, state, { op: 'xrefs', address: args.address })
        else if (action === 'call_graph') result = await handle(ctx, state, { op: 'graph', address: args.address, direction: args.direction })
        else if (action === 'segments') result = await handle(ctx, state, { op: 'segments' })
        else if (action === 'names') result = await handle(ctx, state, { op: 'names', query: args.query, offset: args.offset, limit: args.limit })
        else if (action === 'bytes') result = await handle(ctx, state, { op: 'bytes', address: args.address, length: args.length })
        else if (action === 'search_bytes') result = await handle(ctx, state, { op: 'search_bytes', pattern: args.pattern, mask: args.mask, limit: args.limit })
        else if (action === 'report') result = await handle(ctx, state, { op: 'report', notes: args.notes, includeFunctions: args.include_functions, includeStrings: args.include_strings, template: args.template })
        else if (action === 'close') result = await handle(ctx, state, { op: 'close' })
        else if (action === 'mode') result = { op: 'mode', creative: { ...state.creative } }
        else if (action === 'modes') result = await handle(ctx, state, { op: 'modes' }, 'agent')
        else if (action === 'ledger') result = await handle(ctx, state, { op: 'ledger', tool: args.tool, evidenceOnly: args.evidenceOnly === true, offset: args.offset, limit: args.limit }, 'agent')
        else if (action === 'readiness') result = await handle(ctx, state, { op: 'readiness', full: args.full === true }, 'agent')
        else if (action === 'evidence_view') result = await handle(ctx, state, { op: 'evidence_view', evidenceId: args.evidenceId, view: args.view }, 'agent')
        else if (action === 'recipe') result = await handle(ctx, state, { op: 'recipe', id: args.recipeId }, 'agent')
        else if (action === 'diff_functions') result = await handle(ctx, state, { op: 'diff_functions', left: args.left, right: args.right }, 'agent')
        else if (action === 'unknowns') result = await handle(ctx, state, { op: 'unknowns', status: args.status, severity: args.severity, domain: args.domain, offset: args.offset, limit: args.limit }, 'agent')
        else if (action === 'unknown_record') result = await handle(ctx, state, { op: 'unknown_record', question: args.question, severity: args.severity, domain: args.domain }, 'agent')
        else if (action === 'analyze_batch') result = await handle(ctx, state, { op: 'analyze_batch', procedures: args.procedures }, 'agent')
        else if (action === 'cfg') result = await handle(ctx, state, { op: 'cfg', procedure: args.procedure }, 'agent')
        else if (action === 'proxy_status') result = await handle(ctx, state, { op: 'proxy_status' }, 'agent')
        else if (action === 'proxy_start') result = await handle(ctx, state, { op: 'proxy_start', port: args.port, confirm: args.confirm === true }, 'agent')
        else if (action === 'proxy_stop') result = await handle(ctx, state, { op: 'proxy_stop', confirm: args.confirm === true }, 'agent')
        else if (action === 'proxy_capture') result = await handle(ctx, state, { op: 'proxy_capture' }, 'agent')
        else if (action === 'coverage') result = await handle(ctx, state, { op: 'coverage' }, 'agent')
        else if (action === 'deep_scan') result = await handle(ctx, state, { op: 'deep_scan', limit: args.limit, includeExternal: args.includeExternal === true }, 'agent')
        else if (action === 'deep_rows') result = await handle(ctx, state, { op: 'deep_rows', query: args.query, offset: args.offset, limit: args.limit }, 'agent')
        else if (action === 'annotate_plan') result = await handle(ctx, state, { op: 'annotate_plan', prefix: args.prefix, limit: args.limit }, 'agent')
        else if (action === 'annotate_apply') result = await handle(ctx, state, { op: 'annotate_apply', items: args.items, confirm: args.confirm === true }, 'agent')
        else if (action === 'authorization') result = await handle(ctx, state, { op: 'authorization' }, 'agent')
        else if (action === 'catalog') {
          const catalog = await handle(ctx, state, { op: 'catalog', refresh: args.refresh === true }, 'agent')
          // 模型只需要名单、分类和风险等级；完整说明留给界面。
          result = {
            ...catalog,
            tools: catalog.tools.map((tool) => ({ name: tool.name, category: tool.category, risk: tool.risk })),
          }
        }
        else if (action === 'invoke') result = await handle(ctx, state, { op: 'invoke', tool: args.tool, args: args.arguments, confirm: args.confirm === true }, 'agent')
        else throw new Error(`未知 action：${action}`)
        return { ok: true, ...result }
      } catch (error) {
        return { ok: false, error: formatError(error), code: typeof error?.code === 'string' ? error.code : null }
      }
    },
  }
}

export function apply(ctx) {
  const state = createState()
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: API_PATH,
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'POST only' })
        return
      }
      if (!sameOrigin(req)) {
        sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' })
        return
      }
      try {
        const raw = await readBody(req)
        const text = raw.trim()
        const request = text === '' ? {} : JSON.parse(text)
        if (request === null || typeof request !== 'object' || Array.isArray(request)) {
          throw new Error('请求体必须是 JSON 对象')
        }
        const result = await handle(ctx, state, request, 'ui')
        sendJson(res, 200, { ok: true, ...result })
      } catch (error) {
        sendJson(res, 200, { ok: false, error: formatError(error), code: typeof error?.code === 'string' ? error.code : null })
      }
    },
  }))
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: UPLOAD_PATH,
    handler: handleUpload,
  }))
  ctx.effect(() => {
    // 装载时清一次，并起一个定时器周期性清理 —— 原来只在装载时跑一次，
    // 长驻进程里 7 天过期实际永远不会触发（审计 N-03）。
    void pruneUploads()
    const timer = setInterval(() => { void pruneUploads() }, UPLOAD_PRUNE_INTERVAL_MS)
    if (typeof timer.unref === 'function') timer.unref()
    return () => clearInterval(timer)
  })
  ctx.effect(() => ctx.tools.register(toolDefinition(ctx, state)))

  // 供“逆向分析模式”预设解析随包技能目录：skill-filesystem 的 customSkillDirs
  // 需要绝对路径，而包可能被链接/搬运到任意位置，所以用模块位置解析一次。
  const packageRoot = fileURLToPath(new URL('..', import.meta.url))
  ctx.provide('reaWorkbench', Object.freeze({
    paths: Object.freeze({
      root: packageRoot,
      skills: join(packageRoot, 'skills'),
    }),
  }))

  ctx.logger?.info?.('rea-workbench: 就绪（POST %s；上传 %s；模型工具 rea_workbench；模式 逆向分析模式）', API_PATH, UPLOAD_PATH)
}

export default { name, inject, apply }
