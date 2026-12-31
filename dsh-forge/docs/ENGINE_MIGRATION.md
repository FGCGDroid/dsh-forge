# 引擎迁移记录

## 来源

Craft 业务模块来自 [dsh-craft-anything-mode](https://github.com/FGCGDroid/dsh-craft-anything-mode) 的 `3e0d9c85e5a1446acfa5f5736fd94ba6eadc7bfa`，采用 MIT 许可。许可文本保留在 `src/engines/craft/LICENSE`。原模块和测试迁入后修复了路径规范化与策略注册表的继承属性检查。测试中的模块路径已调整。

[REA Workbench](https://github.com/FGCGDroid/rea-workbench) 基线为 `a5c517c12b379be42688fa56b7c40fab15be73c5`。该仓库提供 DSH 工作台与 MCP 工具桥接，实际反编译及运行时能力来自外部服务。Forge 增加独立本地文件初筛、ZIP 目录读取、ASCII 字符串比较和受控提供器接口。

## 当前范围

Craft 的需求、规格、计划、阶段、证据、范围、检查点、审查和工具定义已迁入。`prepareCraft` 将规格验证与统一证据交接连接。`src/engines/craft/index.js` 保留上游宿主入口供兼容测试，Forge 不要求安装原插件。v1.5.0 起 `dsh-forge` 的 `apply()` 默认以 `forge_craft_*` 命名空间注册 13 个内置 Craft 工具（可用 `builtinCraftTools: false` 关闭），并恢复自包含的 G1–G5 门禁：`evaluateCraftGates`/`craft_gate` 只读磁盘事实，`craft_run` 收敛阶段自动评估；净室 `craft_spec write` 也要求已锁模式并经过路径/策略边界检查。

REA 本地初筛不会执行样本或解压文件。格式判断基于文件头及扩展名，字符串扫描和 ZIP 目录均有上限。PE、ELF 和 Mach-O 支持有界的结构元数据读取，部分格式可读取符号和导入信息。`src/adapters/dsh-rea.js` 可通过宿主 Agent 作用域内的已登记 MCP 工具执行经授权且通过输入输出校验的操作。反编译、调用图、运行时和协议分析仍依赖实际提供器，当前尚未验证这些服务；完整 REA 能力矩阵（Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime/Protocol Analysis）尚未迁入为本地实现，详见 FORGE_2_ACCEPTANCE。

统一账本记录证据来源产物和可见范围。净室交接递归检查证据来源，并拒绝未验证结论作为构建规则。可见范围与深层授权必须由可信宿主提供。v1.5.0 为账本增加 `retrieve` 分层检索与 Evidence 2.0 规范投影，并新增 `ProjectWorkspace`（受限项目目录树、`original/` 只读、原子文件写入）；`prepareCraft`/`createBuildContract`/`BuildWorkspace` 仍是库级接线，尚未全部接入 ForgeService 自动任务路径。此检查不提供操作系统隔离，也不能阻止拥有文件系统权限的进程访问其他目录。

数据库迁移至版本 3 后，任务保存原有状态机历史和每次运行 ID。暂停、取消会撤销租约。实际执行进程的停止仍由宿主负责。旧数据库迁移只保留可恢复的状态快照，无法补回此前未记录的运行历史。

REA 还可从用户提供的 npm 清单和锁文件读取许可证声明，从 HAR 汇总来源、方法、状态和内容类型。HAR 摘要不保留路径、查询、请求头或正文。许可证兼容性需要独立审查。数据库版本 4 增加证据全文索引。
