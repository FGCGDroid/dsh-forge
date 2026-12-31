# FORGE 2.0 架构验收记录

本记录对照《FORGE 2.0 — 完整架构设计与重构实施方案》（架构基线 2.0）与当前仓库 **v1.6.0**。各项以当前可运行代码和测试为依据；“已接线”不等于“外部服务已验收”。真实模型、真实 Ghidra/JADX/Frida/REA MCP 服务、目标机器 Docker 与跨进程隔离仍需在对应环境单独验收。

## 1. v1.6.0 收口项

- **REA 能力矩阵**：`ReaEngine` 暴露 12 个能力域：triage、static-analysis、function-analysis、reference-analysis、call-graph、deep-coverage、feature-trace、version-compare、runtime-analysis、protocol-analysis、license-analysis、evidence-report。6 个有本地有界实现（triage/static/version/protocol/license/evidence-report）；6 个提供器能力（Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis）不伪造本地实现，未注册健康提供器时明确失败。
  - `forge_rea action=capabilities` 返回本地/提供器路由与当前提供器列表；`action=analyze` 先过策略（本地 `rea.analyze`，外部 `rea.provider.analyze`），再经宿主 `reaAuthorizer`，最后带超时/取消/健康检查路由。
  - `apply(ctx, { reaProviders, reaAuthorizer, reaEngine, reaTimeoutMs })` 可注入提供器；`AnalysisProviders` 支持注册、注销、描述与异步健康检查。`createDshReaProvider` 可把宿主 DSH 作用域内 `mcp__rea__*` 工具注册为提供器。
- **Knowledge 与 UI**：SQLite schema 升至 **v7**，新增 `knowledge` 表与 `knowledge_search` FTS5 索引；`KnowledgeBase` 支持 append-only、去重、同 kind `supersedes` revision、按项目/类型/标签查询、关系遍历与分层 retrieve（精确→标题→来源引用→标签→全文→关系图→可选向量 Provider）。向量 Provider 未配置时明确降级，不内置 embedding 服务。
  - `forge_knowledge` 提供 append/get/list/search/retrieve/revisions；`forge_ui action=render` 返回自包含、无脚本、CSP 限制的离线只读 HTML 仪表盘，展示工作流/任务、证据、知识、失败/风险与架构视图，所有动态值转义。
- **Craft 自动构建接线**：`forge_plan` 可携带 `craft: { mode, rules, requirements, plan, specText }`，持久化到计划 artifact；`forge_run` 为配置了 `workspaceRoot` 的 Craft 计划初始化 `ProjectWorkspace` 并创建 `BuildWorkspace(build, capture)`，并把它放入 Adapter context。
  - build/check/review/deliver 任务首次准备时调用 `prepareCraft`，经宿主 `craftAuthorizer`（只来自宿主回调，模型不能通过计划传入授权）生成并登记构建合同 artifact；之后复用同一合同。合同哈希进入任务输入绑定与兼容封装，缺失/拒绝准备会停为 `needs_replan`。
  - 该接线仅在计划带 `craft` 时启用；普通任务与旧库级 API 不受影响。
- **Craft 流水线阶段对齐**：`STAGES` 为 requirements → mode → study → capture → spec → plan → gates → build → check → review → deliver 共 11 阶段；全部只读依据盘上事实，`mode`/`capture`/`review`/`deliver` 为独立阶段，G1–G5 在上游未完成时 blocked。`craft_run` 参数 `stage` 同步为 11 个 id。
- **跨引擎结构化 Artifact Contract**：当任务存在输入绑定时，任务输出 artifact 为 `forge.task.output` 封装，除兼容字段 `inputs` 与原始 `output` 外，新增 `artifact_contract`：
  - `kind=forge.artifact.contract`、生产器（engine/stage/role/adapter/attempt/execution）、subject（workflow/project/task/correlation/plan revision）、输入（证据绑定摘要、证据 id、规格引用、构建合同哈希）、输出哈希与大小、收集产物哈希、验证记录、可选 Craft 构建合同；
  - 自带 `digest`（对不含 digest 的规范 JSON 计算 SHA-256），`validateArtifactContract` 可复核；任务完成状态与 `task.finished` 事件记录 `artifactContractDigest`；
  - Craft、REA 与外部 Adapter 共用该结构；无输入绑定的直接 Runtime 调用仍保持旧原始 JSON 输出。
- **统一 Adapter JSON Schema 执行面**：`validateJsonSchema` 提供无依赖 JSON Schema 子集校验（type/enum/const/oneOf/anyOf、字符串长度/正则、数值范围/排他边界、数组数量/items、required/properties/additionalProperties）。`ToolExecutor`、`createDshReaProvider` 与 Runtime `AdapterRegistry`/`runReadyTasks` 均支持可选 `inputSchema`/`outputSchema`，并与现有 `validateInput`/`validateOutput` 钩子并存；输入不合规不执行，输出不合规不进入 verify。未支持的 JSON Schema 关键字不冒充完整 draft 实现。
- **资源调度与工作区写锁**：新增 `ResourceScheduler`（进程内全局并发额度 + 按项目并发额度，FIFO 等待与取消）和 `WorkspaceWriteLocks`（按项目 FIFO 互斥写锁，取消等待者不占额度）；Runtime 在领取后按项目获取额度，build/edit/apply/fix/deliver/check 阶段串行写锁，完成/失败均在 finally 释放。`ForgeService` 默认共享这两个调度器，`apply` 支持 `maxConcurrentTasks` / `maxProjectTasks`，`service.resources()` 暴露当前快照。
- **L0–L5 风险映射**：`RISK_LEVELS` 固定为 L0 只读观测、L1 可审计追加、L2 受控本地写入、L3 本地执行、L4 外部系统/安全敏感、L5 破坏性/不可逆；所有登记动作带 `riskLevel`，策略结果带 `risk_level/risk_name`，支持 `maxRiskLevel` 上限（超限 `RISK_EXCEEDS_CEILING`，未知等级 `RISK_LEVEL_UNKNOWN`）。REA 能力/本地分析/提供器分析也分别登记。
- **产物默认外置**：SQLite schema v7 新增 `artifact_files(project_id, hash, path, size)`；`ForgeService` 默认把产物内容写到 `workspaceRoot/artifacts`，未配置工作区但使用文件数据库时写到 `<db 所在目录>/forge-data/artifacts`，数据库 artifacts 行只保留元数据/空内容与文件引用；读取时校验 SHA-256，缺失或篡改直接报错。直接使用 `ForgeStore` 未传 `artifactDirectory` 时仍保留旧 BLOB 兼容路径。

## 2. 新版方案逐节对照

| 方案章节 | 当前实现（v1.6.0） | 验证与明确边界 |
|---|---|---|
| §1 产品定位 | **已对齐（受控能力）**：Craft 内置，REA 本地能力 + 提供器路由，Forge 不依赖外部 Craft 插件即可使用。 | 6 个 REA 深层能力仍必须由外部提供器实现；未验证真实 Ghidra/JADX/Frida/MCP 服务。 |
| §2 总体架构 | **已对齐（单体核心）**：控制面/编排 Runtime/策略/引擎/共享核心分层；新增 Knowledge、UI、资源调度、写锁与统一 Artifact Contract。 | UI 是离线只读 HTML，不是独立交互式服务；资源额度/写锁是进程内，不是跨进程分布式锁或 OS 沙箱。 |
| §3 自主 Agent 调度 | **已对齐（本地运行链）**：DAG、Runtime worker、项目额度、写锁、超时/取消/重试退避、租约恢复、DSH 原生子智能体执行；任务准备/健康/授权/执行/验证/产物契约按顺序约束。 | 没有独立 Intent Parser；模型计划/任务拆解由 DSH Agent 或确定性 Planner 提供；真实模型长任务与压力尚未验收。 |
| §4 REA Engine | **已对齐接口，能力按来源区分**：12 域矩阵；triage/static/version/protocol/license/evidence-report 有本地实现；Function/Xrefs/Call Graph/Deep Coverage/Feature Trace/Runtime 由提供器路由并 fail-closed。 | 提供器能力未注册时 `REA_PROVIDER_REQUIRED`；提供器不健康时 `REA_PROVIDER_UNAVAILABLE`；没有本地完整反编译/动态分析实现。 |
| §5 Craft Engine | **已对齐流水线**：需求/模式/研究/证据捕获/规格/计划/G1–G5/构建/检查/评审/交付 11 阶段；G1–G5 从盘上事实判定；`forge_plan.craft` 驱动自动构建合同与独立 BuildWorkspace。 | 真实代码构建与测试仍由宿主工具/Adapter 权限执行；该接口不提供 OS 隔离，也不替代实际工具验收。 |
| §6 Hybrid | **已对齐结构化合同**：Hybrid DAG、证据绑定/过期重规划、独立验证、跨引擎 Artifact Contract 贯穿任务输出、Craft 构建合同与 REA/外部 Adapter。 | Contract 只表达并校验结构/哈希/绑定，不证明外部工具结果真实或充分；独立验证与证据审计仍需宿主执行。 |
| §7 统一数据模型 | **已对齐核心实体**：Project/Task/Run/Evidence/Artifact/Report、Knowledge 实体、Approval 持久化、项目工作区、SQLite v7。 | `CONFIRMED` 仍通过 `verified/trustLevel` 表达，核心四状态未改变；Specification/AgentRun 仍为引用/任务字段而非独立表；Knowledge 向量仅 Provider 接口。 |
| §8 执行体与适配器 | **已对齐执行面**：注册/注销、健康、能力、超时、取消确认、collectArtifacts、shutdown 审计；ToolExecutor/REA 桥/Runtime 统一支持可选 JSON Schema；Artifact Contract 记录适配器与验证。 | JSON Schema 为受支持子集；未提供完整第三方执行器沙箱；外部提供器必须按真实服务单独验收。 |
| §9 安全模型 | **已对齐策略层**：默认拒绝、审批绑定/持久化/一次性消费、L0–L5 映射与上限、路径门禁、净室边界、不可信数据边界、REA 宿主授权回调、计划不可注入授权。 | 不是 OS 沙箱；宿主绕过插件直接使用 fs/shell/网络不在本层控制；净室完全隔离仍依赖独立工作区/容器/权限。 |
| §10 存储 | **已对齐默认路径**：SQLite WAL/FTS5、事件信封、checkpoint、Knowledge FTS；ForgeService 默认产物外置、DB 仅元数据/引用、读时哈希校验；工作区目录树与原子写入。 | ForgeStore 直接构造且未传 artifactDirectory 时保留 BLOB 兼容；产物外置目录由宿主保护；未实现跨进程文件锁。 |
| §11 目标目录结构 | **基本对齐**：`src/engines/{rea,craft}`、`src/evidence`、`src/security`、`src/reports`、`src/cli`、`src/storage`、`src/knowledge`、`src/ui` 均存在。 | 无独立 `src/orchestrator` 目录，编排位于 `src/orchestration`；CLI 未新增全部内部引擎子命令，内置能力通过工具与库导出使用。 |
| §12 技术选型 | **对齐基础选型**：JavaScript/Node、SQLite、FTS5、Node Test Runner、事件审计、Provider 化检索。 | 向量 Provider 无内置 embedding 服务；未使用 Rust，无性能压测结论。 |
| §13 重构路线 | **已完成本地可验证路线**：P0/P1/P2、Craft 迁移、REA 能力接口、Hybrid Artifact Contract、Knowledge/UI、资源锁、产物外置均落地。 | 外部真实服务/模型/部署验收不在本地代码可控范围，不能标为已完成。 |
| §14 测试验收 | **本地全量 427/427**；新增 Knowledge/UI、REA 矩阵、Schema 执行面、Artifact Contract、资源额度/写锁、L0–L5 回归；发布前需重新跑真实 DSH 冒烟、secret-scan 与 CI。 | 未验证真实模型长任务、真实 REA 外部服务、目标机器 Docker、跨进程锁与长期并发稳定性。 |
| §15 最终架构决策 | **方向一致**：单体核心 + 多 Agent 执行 + REA/Craft 双引擎 + 统一证据/知识/安全/Artifact Contract 底座。 | 这是 v1.6.0 的代码交付与验收范围；外部环境验收仍需执行并另行记录。 |

## 3. 仍需外部环境验收

1. 用真实 Ghidra/JADX/Frida/REA MCP 服务注册 `reaProviders`，逐项验证 Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis 的真实结果、健康与取消语义。
2. 用真实模型路由运行较长的 REA/Craft/Hybrid 工作流，验证子智能体隔离预设、产物契约、独立验证和成本/时间上限；本地测试使用固定 DSH Agent 与模拟模型响应。
3. 在目标机器执行容器隔离构建、真实 Docker 镜像摘要、清理与产物导出验收；本地 CI 仅证明已有容器作业通过。
4. 如需要跨进程工作区互斥，应在宿主层增加文件/数据库分布式锁；当前 `ResourceScheduler`/`WorkspaceWriteLocks` 明确为进程内额度与串行机制。
5. Knowledge 向量检索需要宿主提供 embedding Provider；当前未配置时降级到词法/图检索，不伪造语义召回。

## 4. 测试入口

```bash
npm run check
node tests/real-dsh/smoke.mjs
node tests/real-dsh/plugin-smoke.mjs
node scripts/secret-scan.mjs
```

运行 `npm run check` 当前 **427/427** 通过。真实 DSH 测试需要先安装 `tests/real-dsh` 的固定依赖；容器测试见 [隔离构建](CONTAINER_BUILD.md)。明确保留的边界：不是 OS 沙箱；未实现完整事件重放/历史 checkpoint 回滚；未默认注册容器 Adapter；外部提供器、真实模型、目标机器 Docker 与跨进程锁需单独完成。
