# 引擎迁移记录

## 来源

Craft 业务模块来自 [dsh-craft-anything-mode](https://github.com/FGCGDroid/dsh-craft-anything-mode) 的 `3e0d9c85e5a1446acfa5f5736fd94ba6eadc7bfa`，采用 MIT 许可。许可文本保留在 `src/engines/craft/LICENSE`。原模块和测试迁入后修复了路径规范化与策略注册表的继承属性检查。测试中的模块路径已调整。

[REA Workbench](https://github.com/FGCGDroid/rea-workbench) 基线为 `a5c517c12b379be42688fa56b7c40fab15be73c5`。该仓库提供 DSH 工作台与 MCP 工具桥接，实际反编译及运行时能力来自外部服务。Forge 增加独立本地文件初筛、ZIP 目录读取、ASCII 字符串比较和受控提供器接口。

## 当前范围

Craft 的需求、规格、计划、阶段、证据、范围、检查点、审查和工具定义已迁入。`prepareCraft` 将规格验证与统一证据交接连接。`src/engines/craft/index.js` 保留上游宿主入口供兼容测试，Forge 不要求安装原插件。`dsh-forge` 的 `apply()` 默认以 `forge_craft_*` 命名空间注册 13 个内置 Craft 工具（可用 `builtinCraftTools: false` 关闭），并恢复自包含的 G1–G5 门禁：`evaluateCraftGates`/`craft_gate` 只读磁盘事实。v1.6.0 起 `STAGES` 对齐 requirements/mode/study/capture/spec/plan/gates/build/check/review/deliver 共 11 阶段；`forge_plan.craft` 在 `forge_run` 中初始化 `BuildWorkspace`，首次进入 build/check/review/deliver 时经宿主 `craftAuthorizer` 调用 `prepareCraft`，登记构建合同 artifact 并把哈希绑定到任务，后续复用。净室 `craft_spec write` 仍要求已锁模式并经过路径/策略边界检查。

REA 本地初筛不会执行样本或解压文件。格式判断基于文件头及扩展名，字符串扫描和 ZIP 目录均有上限。PE、ELF 和 Mach-O 支持有界的结构元数据读取，部分格式可读取符号和导入信息。`ReaEngine` 暴露 12 域能力矩阵：triage、static-analysis、version-compare、protocol-analysis（HAR 摘要）、license-analysis、evidence-report 有本地有界实现；Function Analysis、Reference Analysis（Xrefs/Callers/Callees）、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis 由提供器执行。v1.6.1 起当前 DSH 已安装 `dsh-rea-workbench` 时会自动注册 `rea-workbench` 提供器，按当前 Agent 作用域发现 `mcp__rea__*` 工具并做能力级健康检查；`forge_rea` 先过策略与默认只读授权/宿主 `reaAuthorizer` 再路由，写/系统工具还受工作台门禁与创造模式授权约束。`input.tool` 可在能力允许集合中选择具体工具。未注册/不健康时仍分别 `REA_PROVIDER_REQUIRED` / `REA_PROVIDER_UNAVAILABLE`，不伪造结果。`createDshReaProvider` 继续支持宿主显式提供器与输入/输出 Schema；真实目标上的外部服务结果仍需逐项验收。

统一账本记录证据来源产物和可见范围。净室交接递归检查证据来源，并拒绝未验证结论作为构建规则。可见范围与深层授权必须由可信宿主提供。账本包含 `retrieve` 分层检索与 Evidence 2.0 规范投影；KnowledgeBase 独立提供项目知识、revision、关系与分层检索；`ProjectWorkspace` 提供受限目录树、`original/` 只读与原子文件写入。v1.6.0 起 `prepareCraft`/`createBuildContract`/`BuildWorkspace` 已接入 ForgeService 的 `forge_plan.craft` → `forge_run` 自动任务路径，任务输出带跨引擎 Artifact Contract；ForgeService 默认将产物外置到 artifacts 目录并在读取时校验哈希。此检查不提供操作系统隔离，也不能阻止拥有文件系统权限的进程访问其他目录。

数据库迁移至版本 3 后，任务保存原有状态机历史和每次运行 ID。暂停、取消会撤销租约。实际执行进程的停止仍由宿主负责。旧数据库迁移只保留可恢复的状态快照，无法补回此前未记录的运行历史。

REA 还可从用户提供的 npm 清单和锁文件读取许可证声明，从 HAR 汇总来源、方法、状态和内容类型。HAR 摘要不保留路径、查询、请求头或正文。许可证兼容性需要独立审查。数据库版本 4 增加证据全文索引，版本 5 增加持久化审批，版本 6 增加 Knowledge/FTS5，版本 7 增加 `artifact_files` 外部产物引用。
