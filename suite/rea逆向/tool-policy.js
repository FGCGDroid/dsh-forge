/**
 * 门禁工具名集合 —— **唯一真源**。
 *
 * 两个消费者必须共用这一份，否则会漂移（ADR-0007 §4.1）：
 *   1. `index.js`   —— `rea_workbench` 的 action 门禁判定
 *   2. `policy.js`  —— 预设作用域内的 `ctx.tools.restrict` 收敛
 *
 * 判据来源：REA MCP 工具的写/系统语义。清理类工具**始终放行**——
 * 关闭会话、读取会话状态不该被"创造模式"挡住，否则出错后连收尾都做不了。
 */

/** 写操作：修改 REA 分析数据库、证据包或未知项清单。 */
export const WRITE_TOOLS = new Set([
  'set_address_name', 'set_addresses_names', 'set_comment', 'set_inline_comment',
  'annotate_native_function', 'set_bookmark', 'unset_bookmark',
  'record_unknown', 'update_unknown',
  'import_evidence_bundle', 'import_managed_reconstruction', 'export_evidence_bundle',
])

/** 系统操作：启动进程/调试器/浏览器、写入文件、操作设备。 */
export const SYSTEM_TOOLS = new Set([
  'extract_artifact', 'extract_firmware', 'export_web_scripts', 'recover_javascript_sources',
  'capture_browser_scenario', 'capture_electron_scenario', 'capture_process_scenario',
  'capture_native_ui_scenario', 'capture_adb_screen', 'collect_adb_bugreport',
  'pull_adb_file', 'pull_adb_package', 'push_adb_file',
  'install_adb_package', 'uninstall_adb_package',
  'start_adb_activity', 'start_adb_app', 'stop_adb_app',
  'instrument_with_frida', 'start_frida_session', 'load_frida_script', 'unload_frida_script', 'resume_frida_session',
  'start_gdb_session', 'gdb_console',
  'start_rizin_debug_session', 'rizin_debug_command', 'execute_rizin_command', 'cutter_command',
  'inspect_with_objdump', 'open_jeb_project', 'observe_native_calls',
])

/** 清理与状态查询始终可用。 */
export const CLEANUP_TOOLS = new Set([
  'close_gdb_session', 'close_rizin_debug_session', 'close_frida_session', 'close_binary',
  'gdb_session_status', 'rizin_debug_session_status', 'frida_session_status',
])

export const WRITE_PATTERN = /^(set_|annotate_|record_|update_|import_|patch_|rename_|delete_|remove_)/
export const SYSTEM_PATTERN = /^(capture_|start_|stop_|install_|uninstall_|push_|pull_|collect_|instrument_|load_|unload_|resume_|execute_|gdb_|rizin_|cutter_|jeb_|frida_|export_web_|recover_|extract_)/

/** 给 `ctx.tools.restrict({ deny })` 用的扁平数组（去重 + 排序，便于 diff 与断言） */
export const GATED_TOOL_NAMES = Object.freeze(
  [...new Set([...WRITE_TOOLS, ...SYSTEM_TOOLS])].sort(),
)

/**
 * 该工具是否应受门禁约束。
 * 清理类一律放行，即使它的名字命中了前缀正则。
 */
export function isGatedTool(name) {
  if (typeof name !== 'string' || name === '') return false
  if (CLEANUP_TOOLS.has(name)) return false
  return WRITE_TOOLS.has(name) || SYSTEM_TOOLS.has(name) || WRITE_PATTERN.test(name) || SYSTEM_PATTERN.test(name)
}
