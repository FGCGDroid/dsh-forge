# 深锻 · Forge

Forge 提供软件研究与独立重建的共享核心、证据账本和 DSH 调度接口。当前版本 **v1.5.0** 开始对齐《FORGE 2.0 完整架构与重构方案》：内置 Craft 引擎工具 `forge_craft_*`、自包含 G1–G5 门禁、审批持久化、项目工作区、统一 Evidence 投影与分层检索。现有 `forge` 预设工具继续提供契约、策略和报告操作；工作流使用 15 态任务机、失败传播、可确认取消、证据 revision/重规划、审批绑定与独立宿主验证记录。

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
| `dsh-forge/durable-store` | SQLite 任务、租约、依赖失败传播、重试退避、事件信封、产物、带 revision/CAS/恢复校验的检查点和持久化审批（schema v5） |
| `dsh-forge/evidence-ledger` | 证据记录、精确/标签/全文/关系图分层检索、canonical 投影、revision/supersedes 链和独立验证引用 |
| `dsh-forge/evidence-model` | Evidence 2.0 规范字段投影与完整性/验证保守判断 |
| `dsh-forge/craft-bridge` | 把 Craft `investigation/evidence.jsonl` 桥接到 SQLite 证据账本，保留来源与父子顺序 |
| `dsh-forge/workspace` | 项目工作区目录树、`original/` 只读、路径沙箱、临时写入+fsync+哈希校验+原子改名 |
| `dsh-forge/craft` | 内置 Craft 引擎：需求/规格/计划/编辑/测试/评审/证据/模式/G1–G5/检查点/流水线 |
| `dsh-forge/planner`、`dsh-forge/plan-validator`、`dsh-forge/dsh-workflow` | REA、Craft、Hybrid 计划、统一 DAG 校验（持久化前强制）及受控 DSH 调度 |
| `dsh-forge/forge-service` | 插件级 `ForgeService` 单例：统一装配 Planner / PlanValidator / DurableStore / Runtime / AdapterRegistry，供 DSH 编排工具共享 |
| `dsh-forge/dsh-native` | DSH 原生执行器：通过 `ctx.subagents` 启动托管子智能体；研究/规划、审查、证据分析角色强制只读预设，依赖结果按不可信数据传入 |
| `dsh-forge/rea` | 本地文件初筛、结构元数据及版本比较 |
| `dsh-forge/craft-prepare`、`dsh-forge/build-contract` | 规格检查和证据交接 |
| `dsh-forge/dsh-rea` | 经授权调用宿主已注册的 REA 工具 |
| `dsh-forge/container-build` | 使用本地固定镜像执行隔离构建检查；`/work` 只读、专用 `/out` 导出并在宿主侧重验路径/大小/类型/哈希 |

模块调用示例和限制见 [持久化与调度](docs/DURABLE_CORE.md)、[引擎迁移记录](docs/ENGINE_MIGRATION.md) 和 [隔离构建](docs/CONTAINER_BUILD.md)。

DSH 工具入口（均由同一个 `ForgeService` 实例处理，旧 `forge` 工具保留兼容）：

- `forge_plan`：生成并校验计划，持久化计划、任务与工作流元数据（`workflowId = planId`）；支持 `requiredEvidence`、`specRef`、`replanOf` 与 `replanReason`，新 revision 不会覆盖旧计划。每次请求生成 `correlationId` 并写入计划、任务状态与工作流记录；执行时把证据绑定摘要、规格引用和计划 revision 带入任务输入绑定。
- `forge_run`：启动统一 Runtime，立即返回 `workflowId / planId / correlationId / requestCorrelationId / running`；宿主提供 `subagents` 服务时默认由当前 DSH 会话下的托管子智能体执行（`adapterName=dsh-native`）。研究/规划、审查、证据分析角色使用只读预设（默认 `forge-readonly`），其他角色沿用当前预设；依赖结果明确标为不可信数据。宿主按 `role` 注册的外部 Adapter 优先；每次任务执行仍需审批。声明非幂等的 Adapter 不会被自动重试。
- `forge_status`：按 `workflowId` 或 `planId` 查询持久化状态与任务状态，返回工作流 `correlationId` 与本次请求的 `requestCorrelationId`。
- `forge_approve`：为工作流的 adapter 执行签发限时、绑定 `project / taskId / taskHash / adapterName / attempt` 的审批；DSH 宿主在 `tools/pre-execute` 上要求用户确认后才会执行该工具，一次审批只消费一次。模型面旧 `forge` 的 `policy kind=grant` 已拒绝签发。
- `forge_cancel`：向活动 Runtime 发出取消请求，返回 `cancel_requested` 且 `terminated:false`；实际停止状态以 `forge_status` 为准。
- `forge_report`：输出任务状态、失败/阻塞项、证据与可信等级统计、证据来源（含 limitations）、规格/证据绑定漂移、已验证/未验证任务及残余风险，并在 JSON 与 Markdown 中带 `correlationId`；不替代独立验证、证据台账校验或产物审计。宿主可在 `ForgeService` 注入 `independentVerify`，未注入时报告如实列为未验证。
- `forge_evidence`：追加证据、写入 supersedes revision、查询/检索/修订历史，并用独立支持证据验证；`import-craft` 可在 `importRoots` 允许目录内把 Craft 文件证据桥接到 SQLite（同 id 内容变化生成新 revision）；证据不足会使受门禁阶段停为 `needs_replan`，被绑定证据变化或过期会停为 `SPEC_STALE`。
- `forge_evidence action=retrieve`：按精确字段（ID/哈希/路径/符号）→ 标签 → 全文 → 关系图 → 可选向量 Provider 分层返回；未配置向量时明确降级。
- **内置 Craft 工具** `forge_craft_explore/checkpoint/run/requirements/spec/plan/edit/test/review/evidence/mode/gate/task`：默认注册，可用 `builtinCraftTools: false` 关闭。`forge_craft_gate` 只读评估 G1–G5；`forge_craft_spec` 写入已受模式、策略和路径边界约束。
- 审批持久化：`forge_approve` 写入 SQLite `approvals`（仅存 nonce 哈希），执行时事务消费一次；服务重启后未消费审批仍可用，已消费/过期不可重放。
- 工作区：配置 `workspaceRoot` 时 `forge_plan` 初始化 `projects/<id>/{original,capture,evidence,analysis,specifications,build,checks,checkpoints,agents,reports}` 与 `project.json`；未配置时保持 SQLite 行为。

任务输出 artifact 在存在输入绑定时以 `{ schema_version, kind: 'forge.task.output', correlationId, inputs: { evidenceBindingDigest, specRef, planRevision }, output }` 封装，把结果绑定到输入证据版本和规格 revision；DSH 原生依赖读取会解开 `output`，外部消费方应读取这一封装（旧的无绑定输出保持原始 JSON）。

工作流默认持久化到 `$DSH_HOME/forge/forge.db`（可用 `DSH_FORGE_DB` 或插件配置 `dbPath` 覆盖，SQLite schema v5）。插件加载只注册服务、工具与原生 Adapter，不打开数据库、不自动执行任务；卸载时停止领取新任务、请求取消活动执行并等待其落盘后关闭连接。若宿主没有 `subagents` 服务，则仍使用宿主显式注册的外部 Adapter，不会假装任务已执行。

## 安全与兼容性

宿主负责提供可信的权限配置、输入筛选、审批与结果验证。应用层路径检查无法限制任意宿主进程。`forge-readonly` 预设由本包 patch 插入；宿主需确保升级后重新应用 patch，否则严格角色隔离会在缺失预设时拒绝启动该角色。Runtime 在执行前以 `available===true` fail-closed 调用 `healthCheck`，支持 `collectArtifacts(executionId, context)` 把额外产物与任务完成同事务登记；`shutdownAll` 清理结果可写审计且审计错误随报告返回。容器接口需要可信的本地 Docker 服务和预先加载的固定镜像，默认不会下载镜像；工作区准备后会再次授权，产物有默认二进制伪装文本拒绝策略与可选内容策略钩子，校验后的内容可在清理前交给 Runtime `collectArtifacts` 入账。实际容器隔离验收需在具备该环境的机器上运行。

当前本地静态分析不执行样本。复杂反编译、动态分析和协议分析由当前 DSH 预设中的工具或宿主注册的执行器完成；插件自身不调用 Ghidra/JADX/Frida/Playwright 等外部应用，子智能体实际使用的工具受角色预设与权限约束。现有预设工具不会在加载时自动开启执行。功能覆盖和未完成项见 [架构验收记录](docs/FORGE_2_ACCEPTANCE.md)。

## 安装与贡献

将本目录作为 DSH 插件链接后重启 DSH，选择深锻合集预设。开发与安全说明见 [贡献指南](docs/CONTRIBUTING.md) 和 [威胁模型](docs/THREAT_MODEL.md)。许可证为 MIT，第三方许可见源码内许可文件。
