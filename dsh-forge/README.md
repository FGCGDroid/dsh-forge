# 深锻 · Forge

Forge 提供软件研究与独立重建的共享核心、证据/知识账本和 DSH 调度接口。当前版本 **v1.7.0**（实测 DSH `0.4.1-alpha.1`，`engines.dsh` 固定为 `^0.4.1-alpha.1`）对齐《FORGE 2.0 完整架构与重构方案》：内置 Craft 引擎工具 `forge_craft_*`、自包含 G1–G5 门禁、Craft 自动构建合同与独立 BuildWorkspace、REA 12 域能力矩阵与提供器路由、Knowledge 知识库与离线 UI、统一 Adapter JSON Schema 执行面、跨引擎结构化 Artifact Contract、L0–L5 风险映射，以及默认产物外置存储。可选跨进程租约、受控写入 fencing 和费用预算见 [工作区锁](docs/PROCESS_LOCKS.md) 与 [费用预算](docs/EXECUTION_BUDGET.md)。工作流使用 15 态任务机、失败传播、可确认取消、证据 revision/重规划、审批绑定与独立宿主验证记录。

## 快速检查

需要 Node.js 22.13 或更新版本。

```bash
npm ci --ignore-scripts --legacy-peer-deps
npm run check
npm ci --ignore-scripts --prefix tests/real-dsh
node tests/real-dsh/smoke.mjs
node tests/real-dsh/plugin-smoke.mjs
```

DSH 测试使用固定版本的真实 Agent 和本地模拟模型响应，无需凭据。完整外部模型会话需要单独配置。

## 已实现的模块

| 导出 | 用途 |
|---|---|
| `dsh-forge/durable-store` | SQLite v7：任务、租约、依赖失败传播、重试退避、事件信封、产物、带 revision/CAS/恢复校验的检查点、持久化审批、Knowledge/FTS5 与 `artifact_files` 外部产物引用 |
| `dsh-forge/evidence-ledger` | 证据记录、精确/标签/全文/关系图分层检索、canonical 投影、revision/supersedes 链和独立验证引用 |
| `dsh-forge/evidence-model` | Evidence 2.0 规范字段投影与完整性/验证保守判断 |
| `dsh-forge/knowledge` | KnowledgeBase：append-only、去重、supersedes revision、关系遍历、分层 retrieve 与可选向量 Provider 降级 |
| `dsh-forge/ui` | 自包含、无脚本、CSP 限制的离线只读 HTML 仪表盘渲染（任务/证据/知识/风险/架构视图，动态内容转义） |
| `dsh-forge/workspace` | 项目工作区目录树、`original/` 只读、路径沙箱、临时写入+fsync+哈希校验+原子改名 |
| `dsh-forge/craft` | 内置 Craft 引擎：需求/模式/研究/捕获/规格/计划/G1–G5/构建/检查/评审/交付/编辑/测试/证据/检查点/探索/任务/流水线 |
| `dsh-forge/rea` | `ReaEngine`（12 域矩阵、本地与提供器路由、授权/超时/健康）、`AnalysisProviders`、`forge_rea` 工具定义与本地分析模块 |
| `dsh-forge/artifact-contract` | 跨引擎 Artifact Contract 创建与 digest 校验 |
| `dsh-forge/adapter-schema` | 无依赖 JSON Schema 子集校验器，用于 Adapter/REA 桥的输入与输出契约 |
| `dsh-forge/resources` | ResourceScheduler（全局/项目额度、FIFO 等待与取消）与 WorkspaceWriteLocks（项目写锁） |
| `dsh-forge/craft-prepare`、`dsh-forge/build-contract` | 规格检查、证据交接和构建合同准备 |
| `dsh-forge/planner`、`dsh-forge/plan-validator`、`dsh-forge/dsh-workflow` | REA、Craft、Hybrid 计划、统一 DAG 校验（持久化前强制）及受控 DSH 调度 |
| `dsh-forge/forge-service` | 插件级 `ForgeService` 单例：统一装配 Planner / PlanValidator / ForgeStore / Runtime / AdapterRegistry / Knowledge / 资源调度 / Craft 自动构建 |
| `dsh-forge/dsh-native` | DSH 原生执行器：通过 `ctx.subagents` 启动托管子智能体；研究/规划、审查、证据分析角色强制只读预设，依赖结果按不可信数据传入 |
| `dsh-forge/dsh-rea` | 经授权调用宿主已注册的 REA 工具；支持 Schema 与旧验证钩子，健康数组被归一化 |
| `dsh-forge/container-build` | 使用本地固定镜像执行隔离构建检查；`/work` 只读、专用 `/out` 导出并在宿主侧重验路径/大小/类型/哈希 |
| `dsh-forge/tool-executor` | 宿主提供的工具适配器注册/注销、健康、超时、并发槽位、授权与审计；支持可选 `inputSchema`/`outputSchema` |

模块调用示例和限制见 [持久化与调度](docs/DURABLE_CORE.md)、[引擎迁移记录](docs/ENGINE_MIGRATION.md) 和 [隔离构建](docs/CONTAINER_BUILD.md)。

## DSH 工具入口

均由同一个 `ForgeService` 实例处理，旧 `forge` 工具保留兼容；默认还注册 `forge_craft_*` 13 个内置 Craft 工具。

- `forge_plan`：生成并校验计划，持久化计划、任务与工作流元数据（`workflowId = planId`）；支持 `requiredEvidence`、`specRef`、`replanOf`、`replanReason`，以及可选的 `craft: { mode, rules, requirements, plan, specText }`。授权不能通过计划传入，深层授权只由宿主 `craftAuthorizer` 提供。
- `forge_run`：启动统一 Runtime，立即返回 `workflowId / planId / correlationId / requestCorrelationId / running`；宿主提供 `subagents` 时默认由当前 DSH 会话下的托管子智能体执行（`adapterName=dsh-native`）。研究/规划、审查、证据分析角色使用只读预设，其他角色沿用当前预设；依赖结果明确标为不可信数据。宿主按 `role` 注册的外部 Adapter 优先；每次任务执行仍需审批。声明非幂等的 Adapter 不会被自动重试。Craft 计划配置 `workspaceRoot` 时会准备 `BuildWorkspace` 并在 build/check/review/deliver 前生成/登记构建合同。
- `forge_status`：按 `workflowId` 或 `planId` 查询持久化状态与任务状态，返回工作流 `correlationId` 与本次请求的 `requestCorrelationId`。
- `forge_approve`：为工作流的 adapter 执行签发限时、绑定 `project / taskId / taskHash / adapterName / attempt` 的审批；DSH 宿主在 `tools/pre-execute` 上要求用户确认后才会执行该工具，一次审批只消费一次。
- `forge_cancel`：向活动 Runtime 发出取消请求，返回 `cancel_requested` 且 `terminated:false`；实际停止状态以 `forge_status` 为准。
- `forge_report`：输出任务状态、失败/阻塞项、证据与可信等级统计、来源、规格/证据绑定漂移、已验证/未验证任务及残余风险，并在 JSON 与 Markdown 中带 `correlationId`；不替代独立验证、证据台账校验或产物审计。
- `forge_evidence`：追加证据、写入 supersedes revision、查询/检索/修订历史，并用独立支持证据验证；`import-craft` 可在 `importRoots` 允许目录内把 Craft 文件证据桥接到 SQLite。证据不足会使受门禁阶段停为 `needs_replan`，被绑定证据变化或过期会停为 `SPEC_STALE`。
- `forge_knowledge`：`append / get / list / search / retrieve / revisions`；知识项带 `kind/title/content/tags/source_evidence_ids/relationships/confidence` 等字段，`supersedes` 保持同 kind 生成新 revision；检索分层且向量未配置时明确降级。
- `forge_ui`：`render` 返回工作流离线只读 HTML 仪表盘（CSP 禁止脚本，动态内容全部转义；不写文件、不启动服务）。
- `forge_rea`：`capabilities` 返回 12 域矩阵与当前 Agent 作用域内的真实提供器健康；`analyze` 先走策略，再按能力/路由执行本地有界分析或提供器。Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis 自动接入已安装 `dsh-rea-workbench` 的 `mcp__rea__*` 工具；`input` 可用 `{tool:"analyze_function", args:{...}}` 选择该能力允许的具体工具。默认仅放行本地分析与只读映射，写/系统工具需要宿主 `reaAuthorizer` 并遵守工作台门禁/创造模式授权；没有可见健康工具时 fail-closed。
- **内置 Craft 工具** `forge_craft_explore/checkpoint/run/requirements/spec/plan/edit/test/review/evidence/mode/gate/task`：默认注册，可用 `builtinCraftTools: false` 关闭。`forge_craft_gate` 只读评估 G1–G5；`forge_craft_spec` 写入已受模式、策略和路径边界约束；`forge_craft_run` 阶段为 requirements/mode/study/capture/spec/plan/gates/build/check/review/deliver。

### 统一执行面与产物契约

- Runtime、`ToolExecutor` 与 DSH REA 桥支持可选 `inputSchema` / `outputSchema`，并与旧 `validateInput` / `validateOutput` 钩子并存。输入不合规不调用 `execute`，输出不合规不调用 `verify`；JSON Schema 为受支持子集。
- 存在输入绑定时，任务输出 artifact 为 `{ schema_version, kind: 'forge.task.output', correlationId, inputs: { evidenceBindingDigest, evidenceIds, specRef, planRevision, buildContractHash }, artifact_contract, output }`。`artifact_contract` 结构为 `forge.artifact.contract`，含生产器、subject、证据/规格/构建合同输入、输出哈希、收集产物哈希、验证与可选 Craft 合同，并自带 `digest`；`validateArtifactContract` 可复核。`task.finished` 与任务状态记录 `artifactContractDigest`。无输入绑定的直接 Runtime 调用保持旧原始 JSON 输出。
- `workspaceRoot` 配置后 `forge_plan` 初始化 `projects/<id>/{original,capture,evidence,analysis,specifications,build,checks,checkpoints,agents,reports}` 与 `project.json`；`original/` 只读，路径越界/符号链接被拒。
- 产物默认外置：使用 `workspaceRoot` 时内容写入 `<workspaceRoot>/artifacts`，否则文件数据库写入 `<db 目录>/forge-data/artifacts`；SQLite artifacts 行只保存元数据/空内容，`artifact_files` 保存引用，读取时校验 SHA-256。直接构造 `ForgeStore` 且未传 `artifactDirectory` 时保留旧 BLOB 兼容。
- 审批持久化在 SQLite `approvals`（仅存 nonce 哈希），执行时事务消费一次；重启后未消费审批仍可用，已消费/过期不可重放。
- 资源面：`ResourceScheduler` 限制全局/项目并发额度并保持 FIFO 等待与取消；`WorkspaceWriteLocks` 对同项目 build/edit/apply/fix/deliver/check 写阶段串行。`apply` 支持 `maxConcurrentTasks` / `maxProjectTasks`，`service.resources()` 返回快照。它们是**进程内**额度/锁，不是跨进程锁或 OS 沙箱。
- 风险面：`RISK_LEVELS` 固定 L0–L5，所有策略登记动作带 `riskLevel`，`decide({ maxRiskLevel })` 可设置上限；具体映射见 [安全策略](docs/SECURITY_POLICY.md)。

工作流默认持久化到 `$DSH_HOME/forge/forge.db`（可用 `DSH_FORGE_DB` 或插件配置 `dbPath` 覆盖，SQLite schema v7）。插件加载只注册服务、工具与原生 Adapter，不打开数据库、不自动执行任务；卸载时停止领取新任务、请求取消活动执行并等待其落盘后关闭连接。

## 配置外部 REA 提供器

当前 DSH 已安装并启用 `dsh-rea-workbench` 时，`apply()` 会自动注册 `rea-workbench` 提供器：每次 `forge_rea` 调用都解析当前 DSH Agent 作用域内的 `mcp__rea__*` 工具，并按能力域做健康检查；无需再手工传 `reaProviders`。默认授权只允许只读映射，运行时/写工具仍需宿主配置 `reaAuthorizer`。可用 `autoReaTools: false` 禁用自动接入。

```js
import { apply, AnalysisProviders, ReaEngine } from 'dsh-forge'
import { createDshReaProvider } from 'dsh-forge/dsh-rea'

// probes 为宿主提供的 operations: [{ capability, tool: 'mcp__rea__...', inputSchema?, outputSchema?/validateInput? }]
const provider = createDshReaProvider({ tools, agent, operations, authorize })
apply(ctx, {
  reaProviders: [provider],
  reaAuthorizer: async ({ capability, input, providerId }) => /* 可信宿主逐次授权 */ true,
})
```

也可传 `reaEngine` 覆盖默认实例，或传 `reaTimeoutMs` 限制默认超时。宿主授权回调拒绝时，提供器路由不会调用任何工具。`createDshReaProvider` 支持固定 `agent` 或按调用解析的 `agentFor(context)`，`allowedTools` 限制能力可调用的工具集合；`createDefaultDshReaAuthorizer` 只允许本地模块和只读 MCP 工具。外部真实服务结果仍需逐项验收。

## 安全与兼容性

宿主负责提供可信的权限配置、输入筛选、审批与结果验证。应用层路径检查无法限制任意宿主进程。`forge-readonly` 预设由本包 patch 插入；宿主需确保升级后重新应用 patch，否则严格角色隔离会在缺失预设时拒绝启动该角色。Runtime 在执行前以 `available===true` fail-closed 调用 `healthCheck`，支持 `collectArtifacts(executionId, context)` 把额外产物与任务完成同事务登记；`shutdownAll` 清理结果可写审计且审计错误随报告返回。容器接口需要可信的本地 Docker 服务和预先加载的固定镜像，默认不会下载镜像；工作区准备后会再次授权，产物有默认二进制伪装文本拒绝策略与可选内容策略钩子。实际容器隔离验收需在具备该环境的机器上运行。

当前本地静态分析不执行样本。复杂反编译、动态分析和协议分析由宿主注册的提供器完成；插件自身不调用 Ghidra/JADX/Frida/Playwright 等外部应用。真实模型长任务、真实 REA 外部服务、目标机器 Docker、跨进程写锁与向量服务未在本轮本地测试中验收，不能标为已完成。功能覆盖和剩余边界见 [架构验收记录](docs/FORGE_2_ACCEPTANCE.md)。

DSH 版本由 `package.json.engines.dsh` 约束为 `^0.4.1-alpha.1`；如果运行中的 DSH 超出该范围，宿主会拒绝加载并给出 `incompatible-version`，而不是静默运行未验证版本。

## 安装与贡献

将本目录作为 DSH 插件链接后重启 DSH，选择深锻合集预设。开发与安全说明见 [贡献指南](docs/CONTRIBUTING.md) 和 [威胁模型](docs/THREAT_MODEL.md)。许可证为 MIT，第三方许可见源码内许可文件。
