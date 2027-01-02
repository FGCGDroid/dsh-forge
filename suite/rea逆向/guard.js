/**
 * 主预设作用域内的门禁：**用 `guard` 而不是 `restrict`**（ADR-0008）。
 *
 * 为什么这是主会话唯一可行解：
 *
 *   · `restrict` 会改变 `ctx.tools.get()` 的可见性（"a restricted-away global reads as
 *     absent"）。而 `rea_workbench` 内部就是用 `ctx.tools.get()` 解析工具再
 *     `definition.execute()` —— 一旦收敛，多路复用器自己也拿不到写工具，
 *     合法的"经工具体验门禁后写"通道被一起掐断。这就是 ADR-0006 当初的困境。
 *
 *   · `guard` 挂在**注册表分发路径**上（`checkGuards` 在派发前调用），
 *     而 `rea_workbench` 是**直接**拿 definition 调 `execute()`，根本不经过派发。
 *     于是可以用 guard 拒绝"模型直呼写工具"，同时完全不影响工具体内部调用。
 *
 * 判定依据来自 `ToolExecution` 契约：
 *   - `name`   被调用的工具名
 *   - `parent` 嵌套令牌；**存在即表示这次调用是某个工具内部发起的**
 *
 * 所以规则是：**顶层（模型直呼）门禁工具 → 拒绝；嵌套（工具内部）→ 放行。**
 * 这条规则对未来友好：即使哪天 `rea_workbench` 改成走注册表派发，
 * 它的内部调用带 `parent`，依然不会被自己拦下。
 *
 * 与 ADR-0007 的关系：
 *   ADR-0007 §5.1 曾把"直连 MCP 服务分发"当作长期正解。**这个正解不存在**——
 *   平台的 `mcpManager` 只有 `list / register / watch / restart / probe`，
 *   没有 callTool 之类的直调接口，MCP 工具就是注册表工具。见 ADR-0008。
 */

import { GATED_TOOL_NAMES, isGatedTool } from './tool-policy.js'

export const name = 'rea-tool-guard'

/** 硬依赖：没有 ctx.tools 就挂不上 guard。 */
export const inject = ['tools']

export const DENIAL_CODE = 'REA_TOOL_GATED'

/**
 * 纯判定函数（可独立测试，不依赖 ctx）。
 * @param {{ name?: unknown, parent?: unknown }} execution
 * @returns {{ reason: string, info: { name: string, code: string } } | undefined}
 */
export function decide(execution) {
  const toolName = typeof execution?.name === 'string' ? execution.name : ''
  if (toolName === '') return undefined
  if (!isGatedTool(toolName)) return undefined

  // 嵌套调用 = 某个工具内部发起的（含 rea_workbench 的 invoke）→ 放行
  if (execution?.parent !== undefined) return undefined

  return {
    reason: `「${toolName}」是写操作或系统操作，不允许模型直接调用。`
      + '请改用 rea_workbench：先用 action=catalog 查参数，再用 action=invoke 并显式传 confirm:true；'
      + '写/系统动作还需要在界面上开启「创造模式」。',
    info: { name: toolName, code: DENIAL_CODE },
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    try {
      const dispose = ctx.tools.guard(decide)
      ctx.logger?.info?.(
        'rea-tool-guard: 已挂载门禁（顶层直呼 %d 个写/系统类工具被拒；工具内部调用放行）',
        GATED_TOOL_NAMES.length,
      )
      return dispose
    } catch (error) {
      // 安全增强失败时宁可不生效，也不能让用户开不出会话
      ctx.logger?.warn?.('rea-tool-guard: 挂载失败，降级为放行（不阻断预设）', error)
      return () => {}
    }
  })
}

export default { name, inject, apply }
