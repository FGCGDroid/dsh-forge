# 引擎迁移记录

## 来源

Craft 业务模块来自 [dsh-craft-anything-mode](https://github.com/FGCGDroid/dsh-craft-anything-mode) 的 `3e0d9c85e5a1446acfa5f5736fd94ba6eadc7bfa`，采用 MIT 许可。许可文本保留在 `src/engines/craft/LICENSE`。原模块和测试迁入后修复了路径规范化与策略注册表的继承属性检查。测试中的模块路径已调整。

[REA Workbench](https://github.com/FGCGDroid/rea-workbench) 基线为 `a5c517c12b379be42688fa56b7c40fab15be73c5`。该仓库提供 DSH 工作台与 MCP 工具桥接，实际反编译及运行时能力来自外部服务。Forge 增加独立本地文件初筛、ZIP 目录读取、ASCII 字符串比较和受控提供器接口。

## 当前范围

Craft 的需求、规格、计划、阶段、证据、范围、检查点、审查和工具定义已迁入。`prepareCraft` 将规格验证与统一证据交接连接。`src/engines/craft/index.js` 保留上游宿主入口供兼容测试，Forge 不要求安装原插件。

REA 本地初筛不会执行样本或解压文件。格式判断基于文件头及扩展名，字符串扫描和 ZIP 目录均有上限。PE、ELF 和 Mach-O 支持有界的结构元数据读取，部分格式可读取符号和导入信息。`src/adapters/dsh-rea.js` 可通过宿主 Agent 作用域内的已登记 MCP 工具执行经授权且通过输入输出校验的操作。反编译、调用图、运行时和协议分析仍依赖实际提供器，当前尚未验证这些服务。

统一账本记录证据来源产物和可见范围。净室交接递归检查证据来源，并拒绝未验证结论作为构建规则。可见范围与深层授权必须由可信宿主提供。此检查不提供操作系统隔离，也不能阻止拥有文件系统权限的进程访问其他目录。

数据库迁移至版本 3 后，任务保存原有状态机历史和每次运行 ID。暂停、取消会撤销租约。实际执行进程的停止仍由宿主负责。旧数据库迁移只保留可恢复的状态快照，无法补回此前未记录的运行历史。
