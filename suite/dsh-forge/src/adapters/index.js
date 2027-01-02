/**
 * 适配器层入口（规格 §9：`src/adapters/` 按工具分子目录）。
 *
 * 结构：
 *   registry.js  清单校验 + 生命周期状态机（不执行）
 *   declared.js  §7.3 首批适配器的能力声明（全部 not-implemented）
 *   <id>/README.md  每个适配器"为什么没实现、实现需要什么"
 */

export { ADAPTER_CAPABILITIES, ADAPTER_LIFECYCLE, PLANNED_ADAPTERS, createRegistry, validateManifest } from './registry.js'
export { DECLARED_ADAPTERS, auditDeclared } from './declared.js'
