# DSH 角色权限

默认严格模式下，research、architect、reviewer、evidence-analyst 等受限角色需要预设，并要求提供器明确声明支持 `agentPreset`。宿主还须通过 `nativeOptions.verifyRolePreset` 回调核验实际解析的预设权限。回调只在确认该角色无法使用写入、命令执行或其他禁止工具时返回 `true`，失败或缺失时拒绝启动。

回调接收 `role`、`preset`、`provider`、`parent` 和 `task`。宿主应检查实际生效的工具作用域及继承权限，并保证核验结果与随后启动的预设一致。预设名称本身不能证明权限。当前未提供通用的 DSH 预设权限枚举接口，因此未配置回调的严格受限角色会暂停启动。显式关闭严格模式会失去该保证。

真实 DSH ToolsService 冒烟覆盖作用域权限的正反例。桌面宿主的实际预设、工具继承和模型执行仍需在部署环境验证。
