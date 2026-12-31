# FORGE 2.0 架构验收记录

本记录对照《FORGE 2.0 — 完整架构设计与重构实施方案》（架构基线 2.0）与当前仓库 **v1.5.0**。各项以可运行代码和测试为依据；外部服务、真实模型和目标部署环境需要单独验收。

## 1. 本轮落地（v1.5.0）

- **Craft G1–G5 门禁**：新增 `evaluateCraftGates` 与只读 `craft_gate` 工具，全部从磁盘事实判定：G1 模式/深层授权理由，G2 十节规格，G3 可追踪证据，G4 净室/构建目录边界，G5 检查项全部 matched。`craft_run` 的收敛阶段自动计算门禁，缺失或失败均为 blocked。
- **内置 Craft 引擎可用**：`dsh-forge` 的 `apply()` 默认注册 13 个 `forge_craft_*` 工具（explore/checkpoint/run/requirements/spec/plan/edit/test/review/evidence/mode/gate/task），无需外部 Craft 插件即可在 Forge 会话中使用；`builtinCraftTools: false` 可关闭。
- **Craft 写路径收紧**：`craft_spec write` 现在必须已锁定模式、走策略判定，并拒绝 `../` 越界、符号链接、`craft.json`、`audit/` 与只读目标资料目录写入。`craft_gate` 已登记到 Craft 策略注册表。
- **审批持久化**：SQLite schema 升至 **v5**，新增 `approvals` 表（仅存 nonce 哈希），`ForgeStore.saveApproval/consumeApproval` 通过事务原子消费；`ForgeService` 的重启/多连接路径都使用数据库审批，消费后不可重放，过期审批被拒。审批不再只存在进程内存。
- **项目工作区**：新增 `ProjectWorkspace`（`src/storage/workspace.js`）：创建 `original/capture/evidence/analysis/specifications/build/checks/checkpoints/agents/reports` 与 `project.json`；写入采用临时文件 + fsync + SHA-256 校验 + 原子改名；`original/` 强制只读，越界/符号链接被拒。`ForgeService` 支持 `workspaceRoot` 配置并在计划创建时初始化对应项目目录。
- **统一 Evidence 模型与检索**：新增 `canonicalEvidence`（`evidence_id / source_type / source_artifact_id / source_hash / evidence_type / claim_type / confidence / created_at / agent_run_id / relationships / verified`）及 `forge_evidence action=retrieve`：精确字段 → 标签 → 全文 → 关系图 → 可选向量 Provider；未配置向量时明确降级。`verified` 只来自独立确认。
- **适配器生命周期**：`AdapterRegistry.unregister` 与 `ForgeService.unregisterAdapter`；数据库已打开时记录 `adapter.registered/unregistered` 审计事件。
- **测试**：本地全量 **410/410** 通过；真实 DSH 生命周期与插件冒烟通过。

## 2. 新版方案逐节对照

| 方案章节 | 当前实现 | 验证与明确缺口 |
|---|---|---|
| §1 产品定位 | **部分对齐**：Craft 引擎已内置并通过 `forge_craft_*` 暴露；REA 有本地模块；外部产品仅作可选增强。 | Forge 不必安装外部 Craft 插件即可使用 Craft 工具。REA 尚非完整自足引擎，反编译/运行时/协议等仍依赖实际提供器。 |
| §2 总体架构 | **部分对齐**：编排、业务引擎（Craft 内置、REA 部分）、证据、策略、存储适配器分层存在。 | 无独立 UI；Director 不是独立组件；资源调度与工作区锁未完整实现。 |
| §3 自主 Agent 调度 | **部分对齐**：DAG、Runtime worker pool、并发、尝试预算、重试退避、取消确认、超时、租约恢复、DSH 托管子智能体真实执行。 | 无独立 Intent Parser/Resource Scheduler；无模型额度与工作区写锁；任务拆解仍由确定性 Planner 或模型经 `forge_plan` 提供。 |
| §4 REA Engine | **部分对齐**：本地 triage、ZIP 目录、PE/ELF/Mach-O 结构元数据、版本比较、npm 许可证声明、HAR 摘要、受控 `AnalysisProviders` 与 DSH REA 桥接。 | Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis、Protocol Analysis 无本地完整实现；格式/能力矩阵仍需外部提供器逐项验收。 |
| §5 Craft Engine | **较完整**：已迁入需求/规格/计划/证据/编辑/测试/评审/审查/模式/检查点/任务/探索/流水线引擎；本轮补齐 G1–G5 与内置工具，净室/深层模式锁、只读目标目录、构建目录边界与 `craft_spec` 路径门禁生效。 | 流水线为 7 阶段（requirements/spec/plan/study/build/check/converge），未与方案中每一条阶段命名一一对齐；`BuildWorkspace` 与 `createBuildContract` 仍未接入 ForgeService 自动任务链；真实构建仍主要依赖宿主工具权限。 |
| §6 Hybrid | **部分对齐**：Hybrid DAG、证据绑定/过期重规划、独立验证记录、任务输出绑定与证据桥可用。 | 尚无结构化“跨引擎 Artifact Contract”贯穿 `prepareCraft`/`BuildWorkspace` 的运行路径；主要靠证据账本、计划绑定与任务 artifact 传递。 |
| §7 统一数据模型 | **部分对齐**：核心 Schema、SQLite 任务/证据/产物/检查点；新增 canonical Evidence 视图与分层检索；项目工作区可用。 | Knowledge 实体与知识库 API 尚未实现；`CONFIRMED` 未加入核心四状态枚举（独立确认通过 `verified/trustLevel` 表达）；Approval 已持久化但不作为完整事件溯源实体；Specification/AgentRun 仍主要是任务/证据中的引用。 |
| §8 执行体与适配器 | **部分对齐**：注册/注销、健康检查、能力声明、超时、取消确认、collectArtifacts、shutdown 审计；`dsh-native` 真实宿主路径已验证。 | AdapterRegistry 尚无强制版本清单、统一 JSON Schema 输入/输出校验；ToolExecutor 与 ForgeService 仍未合并为一个统一执行面；外部提供器需按实际服务验收。 |
| §9 安全模型 | **部分对齐**：默认拒绝、策略/审批绑定、审批持久化与一次性消费、taskHash/参数变化失效、角色只读预设、路径门禁、净室边界、不可信数据边界、容器适配器与清理审计。 | L0–L5 未映射为显式统一风险评估枚举；不是 OS 沙箱，宿主绕过工具直接访问文件/网络仍由 DSH/OS 负责；净室完全隔离仍需独立工作区/容器与宿主权限配合。 |
| §10 存储 | **部分对齐**：SQLite WAL/FTS5、事件信封、checkpoint、任务/证据/产物一致性；新增项目工作区目录树与原子文件写入。 | 产物默认仍以 BLOB 存在 SQLite，尚未强制“大产物外置 + DB 只存引用”；`workspaceRoot` 需配置后 ForgeService 才初始化项目目录；成功产物的工作区登记尚未自动接入任务完成事务。 |
| §11 目标目录结构 | **部分对齐**：`src/engines/rea`、`src/engines/craft`、`src/evidence`、`src/security`、`src/reports`、`src/cli`、`src/storage` 实际存在；无空模块冒充。 | 无 `src/orchestrator` 独立目录、无 `src/knowledge`、无 `src/ui`；CLI 仍只提供基线命令。 |
| §12 技术选型 | **对齐基础选型**：JavaScript/Node、SQLite、FTS5、Node Test Runner、事件审计；向量检索接口 Provider 化。 | 向量 Provider 仅提供可选检索接口，未内置 embedding 服务；未使用 Rust，也无性能压力结论。 |
| §13 重构路线 | **持续对齐**：P0 基线、P1 Core、P2 调度、Craft 迁移、Hybrid 计划与部分适配器已落地；本轮补齐门禁、审批、工作区、检索和内置 Craft 暴露。 | 尚未宣称完成 2.0 全部里程碑（完整 REA 迁移、完整 Craft 管线、Knowledge/UI、压力与目标环境验收仍待做）。 |
| §14 测试验收 | **持续验证**：本地 410/410；真实 DSH 生命周期/插件冒烟；容器隔离 CI；新增 gate/workspace/approval/retrieval 回归。 | 未验证真实模型长任务、真实 REA 外部服务、目标机器 Docker、压力/并发长时间测试；上述未验证项不得标为已支持。 |
| §15 最终架构决策 | **方向一致**：单体核心 + 多 Agent 执行 + REA/Craft 双引擎 + 统一证据与安全底座。 | 当前是 v1.5.0 的对齐进展，不是“全部完成”的声明；未验证能力仍以缺口列出。 |

## 3. 下一步优先项

1. 把 `prepareCraft` / `createBuildContract` / `BuildWorkspace` 接入 ForgeService 的 Craft/Hybrid 构建任务路径，使净室证据规则和独立工作区在真实运行链生效。
2. 补齐 REA Function/Xref/Call Graph/Deep Coverage/Feature Trace 的提供器接口与能力矩阵验证，或明确交付为外部提供器。
3. 增加 Knowledge 实体/检索与可选向量 Provider 持久化；把工作区内置为默认存储并完成产物外置与 DB 引用迁移。
4. 把 Craft 流水线阶段与新版 §5 工作流（Mode/Evidence Capture/Review/Deliver）对齐，补充独立 Review/Deliver 验收。

## 4. 测试入口

```bash
npm run check
node tests/real-dsh/smoke.mjs
node tests/real-dsh/plugin-smoke.mjs
node scripts/secret-scan.mjs
```

运行 `npm run check` 当前 **410/410** 通过。真实 DSH 测试需要先安装 `tests/real-dsh` 的固定依赖；容器测试见 [隔离构建](CONTAINER_BUILD.md)。仍明确保留的边界：不是 OS 沙箱；未实现完整事件重放/历史 checkpoint 回滚；未默认注册容器 Adapter；真实模型、外部 REA 服务与目标机器 Docker 验收需单独完成。
