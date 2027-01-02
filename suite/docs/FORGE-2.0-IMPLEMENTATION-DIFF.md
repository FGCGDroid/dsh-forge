> 本报告记录修复前的工作树状态。当前修复结果见 FORGE-2.0-REPAIR.md。

# Forge 2.0 双实现差异审计

## 结论

当前工作树离完整 Forge 2.0 仍有架构级差距。工作树的 `dsh-forge` 是 0.1.0 原型，具备最小任务存储与适配器循环。它没有正式服务入口、DSH 原生调度接线、REA/Craft 内置引擎、完整权限审批、证据与知识体系。原有两个独立工具包在工作树中被删除。不能用原型通过的测试衡量正式实现完成度。

建议唯一迁移路线是以已核验的上游提交 `d34dbe495d163782d13b3364a92387851cc1a985` 的 `dsh-forge/` 为正式代码基线，保留旧工具包作为能力来源和独立产品，先完成兼容性与真实环境验收，再决定原型数据如何迁入。该路线是建议，本次没有执行迁移或恢复。即使正式代码基线一致，真实宿主权限、模型与外部服务仍需现场验证。

## 审计范围与方法

- 工作树根目录 `dsh-forge/`，下称工作树。
- `.sie-work/forge-2-upstream/dsh-forge/`，包版本 1.0.3，下称上游。
- `.sie-work/forge-current/dsh-forge/`，包版本 1.7.0，下称当前参考。
- Git HEAD 为 `6c5b52b48edd69f03d9f7648f4b06adc52a5c62f`。HEAD 的旧工具包和 Forge 入口通过 Git 对象只读检查。
- 补充核对 `.sie-work/forge-review/dsh-forge/`。其 178 个文件的 Git blob 内容与远端仓库 [指定提交](https://github.com/FGCGDroid/dsh-forge/commit/d34dbe495d163782d13b3364a92387851cc1a985) 的 `dsh-forge/` 树匹配。远端核验时该提交为 master 指向；这一结论限定于核验时刻。
- 文件内容比较排除 `node_modules`、`.git` 和 `*.log`，对不含 NUL 的文件规范化 CRLF 为 LF 后计算哈希。报告中内容相同指此口径，未比较文件权限、时间戳或忽略目录内的依赖。
- 除逐文件内容比较外，检查入口注册、状态迁移、权限判断、调用链、数据库迁移、工作区实现及测试代码。对旧工具包的逐项映射属于静态定位，未逐条证明所有行为等价。
- 本次没有执行项目脚本、安装、测试或发布。只新增本报告；未恢复、覆盖、删除或移动现有文件。

## 三份实现与来源

| 对象 | 文件数 | 实际能力 |
| --- | ---: | --- |
| 工作树 | 11 | 0.1.0，元数据预设、`core/store.js`、`core/runtime.js` 和少量测试 |
| 上游 | 133 | 1.0.3，具备 schema、状态机、持久存储、编排与引擎接口 |
| 当前参考 | 174 | 1.7.0，增加服务、原生子智能体、知识、工作区、预算和锁 |
| 补充审阅副本 | 178 | 同为 1.7.0，匹配上述远端提交，包含额外安全修订 |

上游和当前参考有 82 个相同文件、51 个同名但内容不同的文件、41 个仅当前参考存在的文件。工作树与上游或当前参考均没有规范化内容完全相同的文件。工作树与两份参考共有 6 个同名文件，内容全部不同，另有 5 个工作树独有文件。文件数只用于定位，功能结论见下文。

当前参考与补充审阅副本有 157 个文件相同、17 个同名文件不同、4 个仅审阅副本存在。后者新增 `src/security/directory-boundary.js`、`docs/DSH_ROLE_PERMISSIONS.md`、`docs/CODE_STYLE.md` 和 `tests/unit/workspace-boundary.test.mjs`。包版本相同不能证明内容相同。差异集中于根目录身份固定、DSH 角色权限核验、预算单位与可信凭据、跨进程锁的时间和释放边界，以及对应接线和测试。

## 工作树与旧目录

HEAD 的 `dsh-forge/index.js` 仅提供 `dshForge` 只读描述，预设挂载在 `cordis.patch.yml`。工作树仍采用这一类入口，同时新增未跟踪的 `core/` 和 `test/core.test.mjs`。`core/runtime.js` 直接调用 `authorize → execute → verify → putArtifact → finish`，没有接入正式的 ForgeService 或 DSH 子智能体。`core/store.js` 用 SQLite 保存项目、任务、依赖、事件、产物和检查点，包含 DAG 检查与租约；这部分是原型实现。

`rea逆向/` 和 `复刻模式/` 在 HEAD 中存在，工作树显示其跟踪文件被删除。Git 删除记录无法证明删除意图。HEAD 旧 REA 的 `index.js` 是独立工具注册与分析工作台，另有 `client.js`、策略、守卫、语言资源及技能文档。旧 Craft 包含独立工具、阶段、项目、编辑、检查点和测试模块。正式 Forge 内部实现覆盖了许多核心逻辑，旧产品的独立预设、界面、资源及全部工具行为仍需逐项验收。

| 链接 | 解析目标 | 结果 |
| --- | --- | --- |
| `node_modules/dsh-forge` | 工作树 `dsh-forge` | 可解析 |
| `node_modules/@local/rea-workbench` | 根目录 `rea逆向` | Junction 存在，目标不存在 |
| `node_modules/@local/dsh-craft-anything-mode` | 根目录 `复刻模式` | Junction 存在，目标不存在 |
| `node_modules/dsh-rea-workbench` / `node_modules/dsh-craft-anything-mode` | 无 | 未发现 |

Windows PowerShell 的 `Test-Path` 对这两个 Junction 曾返回真。Node 的 `statSync` 对链接和目标均返回 `ENOENT`，因此以实际解析结果判定不可用。工作树清单仍声明 `link:../rea逆向` 和 `link:../复刻模式`，安装及加载依赖有断链风险。

## 功能迁移矩阵

状态针对工作树相对目标能力。旧实现和参考实现的存在不代表已迁入工作树。

| 功能 | HEAD 旧实现 | 上游 1.0.3 | 当前参考 1.7.0 | 工作树 | 迁移状态 |
| --- | --- | --- | --- | --- | --- |
| 工具入口 | 独立包和预设 | Forge 契约工具 | ForgeService 与内置引擎工具 | 只读描述 | 未迁移 |
| 任务状态机 | 旧包各自管理 | 显式状态迁移 | 取消请求、超时、重试、重规划 | 简化的 pending/running 等 | 部分迁移 |
| 持久存储 | 旧工具各自处理 | SQLite v4 | SQLite v7、外置产物、FTS | SQLite v1 | 部分迁移 |
| DAG 与调度 | 预设驱动 | runReadyTasks 与显式执行器 | Runtime、资源调度、写锁、生命周期 | 本地 worker 循环 | 实现不同 |
| DSH Agent | 宿主分别调用工具 | dsh-agent.js 使用 agents.create | dsh-native.js 使用 subagents.startActivation | 无 | 未迁移 |
| 角色权限 | 旧预设限定工具 | 宿主配置 Agent | 预设、提供器能力；审阅副本额外核验真实权限 | authorize 回调 | 未迁移 |
| 审批与风险 | 各包策略 | 策略与审批 | 持久化一次性审批、L0–L5 | 单一授权回调 | 部分迁移 |
| REA 本地分析 | 独立工作台 | triage 与提供器 | 有界本地能力、证据及清单分析 | 无 | 未迁移 |
| REA 外部能力 | 工作台工具 | 显式提供器 | DSH MCP 能力路由、授权与健康检查 | 无 | 未迁移 |
| Craft 阶段 | 独立需求、规格、计划、门禁等 | 内置模块 | 11 阶段、G1–G5、构建合同 | 无 | 未迁移 |
| 工作区 | 旧 Craft 项目及范围检查 | 构建工作区 | 项目与构建工作区、受控写入 | 无 | 未迁移 |
| 根目录防护 | 分散检查 | 基本路径检查 | 当前参考有限，审阅版固定目录身份 | 无 | 未迁移 |
| 锁与预算 | 未见统一实现 | 未见完整接线 | 进程内调度、可选跨进程锁及预算 | 任务租约 | 实现不同 |
| 证据和 Hybrid | 分散证据记录 | 账本与规划 | 证据模型、合同、知识、独立验证 | 产物哈希 | 部分迁移 |
| 独立 Web 客户端 | REA client.js | 未见等价客户端 | 离线只读仪表板 | 无 | 无法确认 |
| 旧预设、技能与本地化 | 独立产品资源 | 预设与内置工具 | Forge 预设及工具作用域 | 旧式依赖链接 | 部分迁移 |

## 代码与功能核对

### 执行与 DSH

上游 `src/orchestration/dsh-workflow.js` 依角色建立 `src/orchestration/dsh-agent.js` 执行器，调用 `agents.create`、`followup`、`whenIdle` 并由宿主提供配置、输入准备和结果验证。当前参考增加 `src/orchestration/dsh-native.js`，通过 DSH 的 `subagents.startActivation` 启动托管子智能体，要求调用方 Agent 和可用提供器，处理取消、释放与结果归一化。`src/orchestration/forge-service.js` 负责计划、运行、状态、审批、取消、报告、证据与知识入口。

Forge 自身保留 Runtime 的 DAG 调度和资源控制。DSH 负责子智能体激活，REA 深层能力及外部执行器仍依赖宿主提供的服务。未发现工作树具备 DSH 原生调度调用。参考实现中的 `dsh-workflow.js` 仍保留显式 Agent API 路线，不能据其存在推断所有路径都使用托管子智能体。

当前参考的角色隔离依赖预设和提供器能力声明。审阅版进一步要求 `agentPreset === true`，并对受限角色调用宿主 `verifyRolePreset`。缺少核验或核验失败时严格模式拒绝启动。预设名称本身不能证明实际工具权限。宿主应核实继承权限和实际启动的预设一致。

### REA

`src/engines/rea/capabilities.js` 定义 12 域。Triage、静态分析、版本比较、协议分析、许可证分析及证据报告有本地路径。函数分析、引用、调用图、深度覆盖、特征追踪与运行时分析依赖外部提供器。`src/adapters/dsh-rea.js` 将外部能力映射至 `mcp__rea__*` 工具，区分读取和系统操作，授权后才执行。

产品包被发现、提供器已注册、工具在当前 Agent 作用域可见、目标分析成功，是四种不同证据。`AnalysisProviders.healthCheck` 在提供器未声明检查时可返回可用，需同时查看具体能力健康结果。旧 REA 的独立 UI、工具覆盖和外部工具真实结果不能由本地 triage 或包存在性证明。

### Craft 与工作区

`src/engines/craft/stages.js` 从需求、模式、研究、证据捕获、规格、计划、G1–G5 门禁到构建、检查、评审、交付计算阶段结果。`tools.js` 提供各阶段工具，`index.js` 注册内置定义，`src/evidence/craft-bridge.js` 与构建合同将证据交接到工作区。旧包的相似文件名不能证明相同权限及结果格式。

`src/storage/workspace.js` 的 ProjectWorkspace 与 `src/engines/craft/workspace.js` 的 BuildWorkspace 分别处理项目和构建文件。审阅版通过 DirectoryBoundary 固定根目录身份，拒绝链接及替换，并在写入前后复核。Linux 在条件满足时使用目录描述符固定遍历；其他平台的路径复核仍存在竞争窗口。`workspaceRequireAnchored` 可要求不支持锚定的平台拒绝运行。直接文件系统访问及外部进程仍须由操作系统权限隔离。

### 锁、预算与权限

`src/security/process-locks.js` 使用共享本地 SQLite 租约和递增 fencing token。受控写入在发布前检查租约，无法约束绕过接口的进程。审阅版以 SQLite 时间计算租约并处理释放失败。`src/security/resources.js` 的并发调度属于进程内机制。锁数据库和项目键不一致时不会协调。

`src/security/execution-budget.js` 预留和结算基于持久化整数额度。审阅版增加单位、凭据来源与唯一凭据 ID；`src/orchestration/runtime.js` 要求可信宿主核验实测 usage，核验失败保留预留。执行器必须实际执行费用上限，原生 DSH 执行器未声明该能力。预算和权限决策不能代替外部执行器隔离。

## 数据与配置兼容性

| 项目 | 判断与处理 |
| --- | --- |
| SQLite 主库 | 工作树 v1 与正式 v1 的基础表结构相近。正式库包含 v2 证据、v3 任务历史、v4 全文索引、v5 审批、v6 知识、v7 外置产物引用迁移。正式库可尝试升级旧结构，仍须用副本验证真实数据与迁移事务。原型拒绝高于 v1 的库。 |
| 任务与检查点 | 原型保存简化状态；正式版维护任务状态历史、运行记录与恢复逻辑。迁移只能构造已有状态，不能补回未记录历史。检查点快照与事件载荷须验证，禁止直接假设可双向读取。 |
| 产物 | 正式服务可将产物外置并校验哈希；直接构造存储时保留 BLOB 路径。迁移须同时核对数据库、产物目录及引用。 |
| 预算库 | 审阅版可补列单位和凭据字段，旧单位默认为 `unspecified`，不能直接当作新货币单位。应核对后迁移或使用新库。 |
| 配置与工具 | 工作树使用本地 link 依赖及旧预设。正式包要求 Node ≥22.13，声明 DSH ^0.4.1-alpha.1，导出服务及子路径，使用工具作用域与宿主回调。须核验预设、工具名、权限、宿主配置及 peer 依赖。 |
| Schema | 正式任务状态扩展，REA 工具、Artifact Contract、审批绑定和适配器 JSON Schema 均有独立契约。支持的 Schema 为子集，不能按同名模块假设行为兼容。 |

## 测试证据

| 证据 | 结果 | 可支持的结论 |
| --- | --- | --- |
| 用户提供的 Packaging | 失败，缺两个工具包目录 | 工作树打包检查未通过 |
| 用户提供的 Presets | 失败，缺两个预设文件 | 旧预设挂载检查未通过 |
| 用户提供的全量 Tests | 沙箱阻止 spawn | 全量未完成，不能判为通过 |
| 用户提供的直接测试 | 16/17 | 仅覆盖该次直接运行的 17 项 |
| 用户提供的 Core 原型 | 5/5 | 仅证明五项原型测试 |
| 用户提供的 REA 检测 | 产品包与 provider 健康状态有差异 | 需要在实际 DSH 作用域逐能力核验 |
| 本次只读审计 | 未运行测试 | 静态代码和文件对照证据 |
| 远端 CI | [指定提交的运行](https://github.com/FGCGDroid/dsh-forge/actions/runs/53260470490) 成功 | Windows/Ubuntu Node 22/24 的 check、secret-scan、真实 DSH 组件冒烟及容器作业成功；仅适用于该远端提交 |

`tests/real-dsh/plugin-smoke.mjs` 使用实际 Cordis、ToolsService、scope 和宿主审批桩，覆盖工具注册与作用域权限正反例。测试中的本地执行器和宿主桩不等于桌面真实模型、真实子智能体权限或真实 REA 目标验收。`tests/real-container/smoke.mjs` 的成功也仅适用于 CI 容器环境。参考代码内包含单元、集成、安全、Craft、锁、预算和工作区边界测试，存在测试文件不等于本地通过。

## 风险分级与唯一后续路线

| 等级 | 风险 | 后续验证 |
| --- | --- | --- |
| 极高 | 错把 0.1.0 当正式基线，或覆盖未跟踪原型和本地修改 | 先保全工作树与数据库，再按已核验提交建立独立迁移分支 |
| 高 | 两个 Junction 断链，独立产品和旧预设丢失 | 对照 HEAD 和产品包安装来源，核实独立加载及预设 |
| 高 | 角色权限、根目录替换、预算结算和锁失效 | 采用审阅版修订，在目标平台验证拒绝路径与竞争 |
| 高 | 数据库及产物不可逆升级 | 复制数据库及产物，在隔离环境验证升级、恢复与回滚 |
| 中 | REA 外部提供器和 DSH 桌面环境差异 | 按真实作用域、目标与授权逐项验收 |
| 中 | 旧 UI、技能、本地化与工具名行为不完全等价 | 逐项确认保留方式和调用方兼容 |

推荐先固定远端指定提交为代码基线，使用其完整 Forge 实现，保留旧 REA/Craft 作为独立产品与功能对照。随后在隔离副本中验证数据库、预设和外部依赖，再接入真实 DSH 角色核验与工作区保护。最后执行全量测试、真实宿主及外部服务验收，记录各自结果。原型中确有独有价值的实现仅在比较后按需迁入。当前没有足够证据支持直接删除旧产品或将原型整体覆盖正式实现。

## 逐文件内容对照

下表覆盖三个目录的文件并集。两份参考的“相同”或“不同”按内容哈希判定。工作树的“不同”表示存在同名文件但内容不同，“无”表示没有该文件。测试行列举部分变更用例名称用于定位，不能据此认定测试通过。

| 文件 | 工作树 | 上游与当前参考 | 说明 |
| --- | --- | --- | --- |
| `.github/workflows/ci.yml` | 无 | 两份相同 | 与上游规范化内容一致 |
| `LICENSE` | 不同 | 两份相同 | 与上游规范化内容一致 |
| `README.md` | 不同 | 两份不同 | 安装与使用说明扩展到工作流、内置引擎及宿主配置。 |
| `checks.js` | 不同 | 无 | 新增文件，见对应模块分析。 |
| `cordis.patch.yml` | 不同 | 两份不同 | 预设挂载工具与权限配置发生变化，需与入口一起验证。 |
| `core/runtime.js` | 不同 | 无 | 新增文件，见对应模块分析。 |
| `core/store.js` | 不同 | 无 | 新增文件，见对应模块分析。 |
| `docs/ADAPTER_SDK.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/ARCHITECTURE.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/BASELINE_AUDIT.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `docs/CONTAINER_BUILD.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/CONTRIBUTING.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `docs/DURABLE_CORE.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/ENGINE_MIGRATION.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/EXECUTION_BUDGET.md` | 无 | 无 | 说明与验收边界更新，见正文对应模块。 |
| `docs/FORGE_2_ACCEPTANCE.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/PROCESS_LOCKS.md` | 无 | 无 | 说明与验收边界更新，见正文对应模块。 |
| `docs/RELEASE_CHECKLIST.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/RELEASE_NOTES.md` | 无 | 无 | 说明与验收边界更新，见正文对应模块。 |
| `docs/SECURITY_POLICY.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/TEST_PLAN.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/THREAT_MODEL.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `docs/USER_GUIDE.md` | 无 | 两份不同 | 说明与验收边界更新，见正文对应模块。 |
| `examples/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `examples/run-demo.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `icon.svg` | 不同 | 两份相同 | 与上游规范化内容一致 |
| `index.js` | 不同 | 两份不同 | 从契约入口扩展为服务及工具注册，内置 Craft、REA 与编排工具。 |
| `package-lock.json` | 无 | 两份不同 | 依赖锁随包清单更新，需与目标安装方式核对。 |
| `package.json` | 不同 | 两份不同 | 扩展子路径导出、测试脚本及 DSH 版本约束。 |
| `schemas/adapter-manifest.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/artifact.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/evidence.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/policy-decision.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/project.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/report.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/run.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `schemas/task.schema.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `scripts/check-skill-dirs.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `scripts/fetch-vendors.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `scripts/render-demo-svg.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `scripts/secret-scan.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `scripts/validate-patch.mjs` | 无 | 两份不同 | 预设静态校验适配新增工具和挂载规则。 |
| `skills/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/adb/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/container-build.js` | 无 | 两份不同 | 容器执行与产物导出路径有变更，须在真实容器环境复核。 |
| `src/adapters/declared.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/dsh-rea.js` | 无 | 两份不同 | 按能力路由多个 REA 工具，区分读取与系统类操作。 |
| `src/adapters/executor.js` | 无 | 两份不同 | 执行器生命周期与工具调用契约调整。 |
| `src/adapters/frida/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/ghidra/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/index.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/jadx/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/playwright/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/registry.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/adapters/schema-validate.js` | 无 | 无 | 适配器 JSON Schema 子集校验。 |
| `src/cli/index.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/core/artifact-contract.js` | 无 | 无 | 跨引擎产物契约与绑定。 |
| `src/core/durable-store.js` | 无 | 两份不同 | 从数据库版本 4 扩至 7，新增审批、知识全文索引及外置产物引用。 |
| `src/core/schema.js` | 无 | 两份不同 | 扩展契约枚举与字段校验，调用方应核对版本。 |
| `src/core/task.js` | 无 | 两份不同 | 扩展取消请求、超时、重试与重规划状态迁移。 |
| `src/engines/craft/LICENSE` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/boundary.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/checkpoint.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/edit.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/evidence.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/explore.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/gate.js` | 无 | 无 | G1–G5 门禁判定。 |
| `src/engines/craft/index.js` | 无 | 两份不同 | 内置工具与宿主会话边界接线调整，增加门禁工具。 |
| `src/engines/craft/plan.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/policy.js` | 无 | 两份不同 | 门禁和授权规则调整，需结合阶段及工作区验证。 |
| `src/engines/craft/prepare.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/project.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/requirements.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/review.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/root.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/runner.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/scope.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/spec.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/craft/stages.js` | 无 | 两份不同 | 按磁盘事实计算 11 阶段及门禁结果。 |
| `src/engines/craft/tools.js` | 无 | 两份不同 | 需求、规格、计划、编辑、测试、评审、证据与任务工具契约调整。 |
| `src/engines/craft/workspace.js` | 无 | 两份不同 | 限制构建写入范围；参考审阅版进一步固定目录身份。 |
| `src/engines/rea/capabilities.js` | 无 | 无 | 12 域能力矩阵及本地或外部路由。 |
| `src/engines/rea/index.js` | 无 | 两份不同 | 提供器注册、健康与本地证据记录接口调整。 |
| `src/engines/rea/inventory.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/rea/structure.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/engines/rea/tool.js` | 无 | 无 | REA 工具定义入口。 |
| `src/engines/rea/triage.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/errors.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/evidence/build-contract.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/evidence/craft-bridge.js` | 无 | 无 | 证据到 Craft 构建合同桥接。 |
| `src/evidence/ledger.js` | 无 | 两份不同 | 证据来源、可见范围及检索与持久化契约扩展。 |
| `src/evidence/model.js` | 无 | 无 | 证据规范投影。 |
| `src/evidence/needs.js` | 无 | 无 | 证据需求与缺口判定。 |
| `src/knowledge/store.js` | 无 | 无 | 知识版本、关系与检索。 |
| `src/logging/logger.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/orchestration/dsh-agent.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/orchestration/dsh-native.js` | 无 | 无 | DSH 托管子智能体适配器；当前参考目录尚缺后续权限核验修订。 |
| `src/orchestration/dsh-workflow.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/orchestration/forge-service.js` | 无 | 无 | 工作流计划、运行、审批、报告、证据与知识服务。 |
| `src/orchestration/plan-validator.js` | 无 | 无 | 计划结构及依赖验证。 |
| `src/orchestration/planner.js` | 无 | 两份不同 | 扩展 Hybrid 及 Craft 计划构建与证据绑定。 |
| `src/orchestration/runtime.js` | 无 | 两份不同 | 接入执行生命周期、调度、租约、预算及独立验证。 |
| `src/reports/report.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/security/approval.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/security/audit.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/security/execution-budget.js` | 无 | 无 | 持久化额度预留和结算。 |
| `src/security/limits.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/security/paths.js` | 无 | 两份不同 | 路径校验规则调整，须结合真实文件系统边界测试。 |
| `src/security/policy.js` | 无 | 两份不同 | 风险级别、默认拒绝与具体操作审批绑定扩展。 |
| `src/security/process-locks.js` | 无 | 无 | 跨进程 SQLite 租约锁。 |
| `src/security/resources.js` | 无 | 无 | 进程内资源并发调度。 |
| `src/security/untrusted.js` | 无 | 两份相同 | 与上游规范化内容一致 |
| `src/storage/workspace.js` | 无 | 无 | 项目目录布局及受控读写。 |
| `src/ui/dashboard.js` | 无 | 无 | 离线只读仪表板。 |
| `test/core.test.mjs` | 不同 | 无 | 新增文件，见对应模块分析。 |
| `test/preset.test.mjs` | 不同 | 无 | 新增文件，见对应模块分析。 |
| `tests/craft/boundary.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/deps-advance.test.mjs` | 无 | 两份不同 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/craft/explore.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/gate.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/craft/governance.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/pipeline.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/project-gate.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 craft_spec write：拒绝 ../ 越界、受保护文件与只读目标目录；未锁模式拒绝 |
| `tests/craft/requirements.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/root.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/runner-review.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/spec-edit.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/stages.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 流水线阶段顺序与 FORGE 2.0 §5 对齐且固定；全空输入 → 大部分阶段 blocked，且每条都有补救办法；检查与评审：没测试结论 → check blocked；有测试没评审 → review ready |
| `tests/craft/task.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/craft/tools.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 十个引擎工具名字与顺序固定 |
| `tests/fixtures/budget-worker.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/fixtures/hostile-output.txt` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/fixtures/lock-counter.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/fixtures/lock-worker.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/fixtures/valid-evidence.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/fixtures/valid-project.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/integration/apply.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 apply() 注册 forge、统一 Runtime 编排工具与内置 Craft 引擎工具（不是只 provide 服务）；内置 Craft 引擎可关闭，且 forge_craft_* 工具真正可执行；apply() 只 provide 一次 dshForge 服务且声明预设 id / 编排入口 |
| `tests/integration/cli.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/integration/container-build.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 container artifact export rejects disallowed types and oversize files, then cleans the output directory；authorization is rechecked after workspace/output preparation and denial leaves no container or files；created container that cannot be removed reports failure, audits it, and still removes exported files |
| `tests/integration/dsh-rea.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 workbench auto provider resolves the calling Agent per invocation and routes allowed MCP tools；default REA authorizer allows bounded local and read-only provider routes only |
| `tests/integration/dsh-workflow.test.mjs` | 无 | 两份不同 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/integration/fixtures.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/integration/forge-service.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/integration/hybrid.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/integration/planner.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/integration/runtime-contract.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/integration/runtime-lifecycle.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/integration/tool-executor.test.mjs` | 无 | 两份不同 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/integration/tool.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 action=policy：模型面拒绝签发审批，宿主签发的审批仍可校验 |
| `tests/real-container/smoke.mjs` | 无 | 两份不同 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/real-dsh/package-lock.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/real-dsh/package.json` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/real-dsh/plugin-smoke.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/real-dsh/smoke.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/security/sec.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 SEC-003 符号链接指向授权目录外 → 拒绝（含目标尚不存在的父级链接） |
| `tests/unit/adapter-schema.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/adapters.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/unit/cli-entry.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/unit/dashboard.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/dsh-native.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/durable-core.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 approvals persist across restart and are consumed exactly once across store instances；artifactDirectory stores artifact content outside SQLite and verifies hash on read；checkpoints carry revision metadata and reject stale compare-and-swap use |
| `tests/unit/errors.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/unit/evidence-ledger.test.mjs` | 无 | 两份不同 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/evidence-model.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/evidence-needs.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/execution-budget.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/knowledge.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/logging.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/unit/plan-validator.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/plugin-manifest.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/policy.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 一次性 nonce：执行路径消费后重放必须拒绝；L0–L5 显式风险映射：每个登记动作有等级，判定结果带 risk_level，可设置上限 |
| `tests/unit/process-locks.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/rea-engine.test.mjs` | 无 | 两份不同 | 新增或改名的用例包括 ReaEngine capability matrix routes local analysis and provider-only capabilities |
| `tests/unit/report.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/unit/resources.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/schema.test.mjs` | 无 | 两份不同 | 测试代码或夹具调整，需按对应模块验证 |
| `tests/unit/task.test.mjs` | 无 | 两份相同 | 与上游规范化内容一致 |
| `tests/unit/workspace.test.mjs` | 无 | 无 | 测试代码或夹具调整，需按对应模块验证 |
| `workflows/README.md` | 无 | 两份相同 | 与上游规范化内容一致 |

## HEAD 旧产品逐文件迁移定位

下表给出旧文件的候选对应位置或待核验事项。对应位置是静态定位，不能作为逐项行为等价证明。HEAD 的 `dsh-forge/` 本身是预设入口和测试，已在前文及三目录对照中说明。

| HEAD 文件 | 对照位置或结论 |
| --- | --- |
| `rea逆向/LICENSE` | 授权文件 |
| `rea逆向/NOTICE.md` | 许可与来源记录需保留 |
| `rea逆向/README.md` | 文档与安装说明 |
| `rea逆向/client.js` | 未发现等价独立 Web 客户端，需核实是否保留 |
| `rea逆向/cordis.patch.yml` | 预设与工具作用域 |
| `rea逆向/cordis.patch.yml.(上传版本）` | 未确认等价迁移 |
| `rea逆向/guard.js` | 策略、路径与工作区门禁，语义需单独核验 |
| `rea逆向/icon.svg` | 界面资源 |
| `rea逆向/index.js` | 入口与工具注册 |
| `rea逆向/locale/en.json` | 本地化资源，未发现逐项等价性证明 |
| `rea逆向/locale/zh.json` | 本地化资源，未发现逐项等价性证明 |
| `rea逆向/package.json` | 包清单及宿主依赖 |
| `rea逆向/policy.js` | src/engines/craft/policy.js 或 src/security/policy.js |
| `rea逆向/skills/rea-annotation.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-authorized-patching.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-call-graph.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-crypto.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-deep-coverage.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-detection-rules.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-evidence-report.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-feature-trace.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-function-analysis.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-interop.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-license-analysis.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-patch-and-sign.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-platform-routing.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-protocol.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-runtime.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-string-xrefs.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-triage.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-unknowns-audit.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/skills/rea-version-compare.md` | 技能说明，未发现逐篇等价性证明 |
| `rea逆向/test/guard.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `rea逆向/test/policy.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `rea逆向/test/smoke.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `rea逆向/tool-policy.js` | src/security/policy.js，工具分类需复核 |
| `复刻模式/.gitattributes` | 配套文档或发布资源，需单独核对 |
| `复刻模式/.github/workflows/validate.yml` | 配套文档或发布资源，需单独核对 |
| `复刻模式/.gitignore` | 配套文档或发布资源，需单独核对 |
| `复刻模式/CHANGELOG.md` | 配套文档或发布资源，需单独核对 |
| `复刻模式/LICENSE` | 授权文件 |
| `复刻模式/README.md` | 文档与安装说明 |
| `复刻模式/checkpoint.js` | src/engines/craft/index.js 中的检查点工具 |
| `复刻模式/cordis.patch.yml` | 预设与工具作用域 |
| `复刻模式/docs/DETAIL.md` | 配套文档或发布资源，需单独核对 |
| `复刻模式/docs/DETAIL.zh.md` | 配套文档或发布资源，需单独核对 |
| `复刻模式/docs/demo.gif` | 配套文档或发布资源，需单独核对 |
| `复刻模式/docs/preview.svg` | 配套文档或发布资源，需单独核对 |
| `复刻模式/edit.js` | src/engines/craft/tools.js 的编辑工具 |
| `复刻模式/evidence.js` | src/engines/craft/tools.js 与 src/evidence/ |
| `复刻模式/explore.js` | src/engines/craft/index.js 中的探索工具 |
| `复刻模式/icon.svg` | 界面资源 |
| `复刻模式/index.js` | 入口与工具注册 |
| `复刻模式/locale/en.json` | 本地化资源，未发现逐项等价性证明 |
| `复刻模式/locale/zh.json` | 本地化资源，未发现逐项等价性证明 |
| `复刻模式/package.json` | 包清单及宿主依赖 |
| `复刻模式/plan.js` | src/engines/craft/plan.js |
| `复刻模式/policy.js` | src/engines/craft/policy.js 或 src/security/policy.js |
| `复刻模式/project.js` | src/engines/craft/workspace.js |
| `复刻模式/requirements.js` | src/engines/craft/requirements.js |
| `复刻模式/review.js` | src/engines/craft/tools.js 的评审工具 |
| `复刻模式/runner.js` | src/engines/craft/tools.js 的测试工具 |
| `复刻模式/scope.js` | src/engines/craft/policy.js 与 workspace.js |
| `复刻模式/skills/craft-anything/SKILL.md` | 技能说明，未发现逐篇等价性证明 |
| `复刻模式/spec.js` | src/engines/craft/spec.js |
| `复刻模式/stages.js` | src/engines/craft/stages.js |
| `复刻模式/test/deps-advance.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/explore.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/governance.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/pipeline.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/requirements.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/runner-review.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/spec-edit.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/stages.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/task.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/test/tools.test.mjs` | 旧测试，参照 V2 对应 tests/；不证明断言等价 |
| `复刻模式/tools.js` | src/engines/craft/tools.js |
| `复刻模式/tools/validate.cjs` | 配套文档或发布资源，需单独核对 |
| `复刻模式/tools/verify-pack.cjs` | 配套文档或发布资源，需单独核对 |
