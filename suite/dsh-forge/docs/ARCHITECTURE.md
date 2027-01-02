# ARCHITECTURE（架构）

## 1. 在 DSH 里的位置

```
DSH Host / Agent Runtime
        │
        └── dsh-forge（本插件：内置 Craft 引擎、REA 本地能力、统一编排与共享核心）
                ├── 预设 forge「深锻·合集」与 forge-readonly「只读（规划/审查）」
                ├── 旧契约工具 forge（7 个动作，兼容保留，进程内状态）
                ├── ForgeService 单例（Planner / PlanValidator / ForgeStore / Runtime / AdapterRegistry）
                ├── 编排工具 forge_plan / forge_run / forge_status / forge_approve / forge_cancel / forge_report / forge_evidence
                ├── 辅助工具 forge_knowledge / forge_ui / forge_rea
                ├── 内置 Craft 工具 forge_craft_*（13 个，默认启用；可经 builtinCraftTools:false 关闭）
                └── Shared Core + Security Core + ProjectWorkspace
```

Forge 自带 Craft 业务模块（`src/engines/craft`，MIT 许可保留），因此**不安装外部 Craft 插件也能在 Forge 会话里使用 Craft 工具**。外部产品包 `dsh-rea-workbench` / `dsh-craft-anything-mode` 仅作为可选增强或旧入口保留，不进入 inject，缺省不影响插件挂载。主预设提供人设、工具行与技能目录；只读预设仅提供文件读取/搜索与任务清单，供研究/规划、审查、证据分析子智能体使用。

## 2. 组件与依赖方向

```
index.js ──► src/cli, src/core, src/security, src/adapters, src/reports, src/engines/craft, src/engines/rea, src/storage, src/knowledge, src/ui
   │
   └─ src/orchestration/forge-service.js ──► planner / plan-validator / core/durable-store / orchestration/runtime
   │
   ├─ src/core/schema.js       核心实体 Schema（无依赖）
   ├─ src/core/task.js         状态机（只依赖枚举）
   ├─ src/core/artifact-contract.js 跨引擎 Artifact Contract 与 digest 校验
   ├─ src/security/policy.js   策略与审批绑定（无依赖）
   ├─ src/security/paths.js    路径边界
   ├─ src/security/limits.js   配额与超时
   ├─ src/security/resources.js 进程内并发额度与项目写锁
   ├─ src/security/untrusted.js 不可信内容
   ├─ src/security/audit.js    审计（依赖 logging）
   ├─ src/logging/logger.js    日志与脱敏
   ├─ src/errors.js            错误分类
   ├─ src/adapters/registry.js 适配器声明清单
   ├─ src/adapters/executor.js 工具级执行器（可注入审计与校验）
   ├─ src/adapters/schema-validate.js Adapter 输入/输出 JSON Schema 子集校验
   ├─ src/adapters/container-build.js 容器隔离构建适配器
   ├─ src/engines/craft/       内置 Craft 引擎（需求/规格/计划/编辑/测试/评审/证据/模式/G1–G5/检查点/流水线）
   ├─ src/engines/rea/         REA 12 域能力矩阵（本地 triage/结构/版本/许可证/HAR；深层能力走提供器路由）
   ├─ src/evidence/            证据账本、规范投影、证据需求/绑定、构建契约、Craft 证据桥
   ├─ src/storage/workspace.js 项目工作区布局与原子写入
   ├─ src/knowledge/store.js   Knowledge 实体、revision、关系与分层检索
   ├─ src/ui/dashboard.js      无脚本、CSP 限制的离线只读 HTML 仪表盘
   └─ src/reports/report.js    报告（依赖 core/schema）
```

规则：

- 业务模块依赖接口，不直接依赖具体外部分析器；本插件没有 `require('./adapters/jadx')` 这类内置实现。
- Security Core 不依赖产品业务逻辑；`src/security/*` 不 import 产品引擎。
- 报告模块只读标准化数据，不调用分析工具；`report.js` 只吃实体对象。

## 3. 数据流

```
用户请求
  │
  ├─ forge_plan ──► ForgeService.plan ──► planGoal → validatePlan → evidenceBinding → submitPlan → ForgeStore（SQLite）
  │                  └─ 可选 workspaceRoot：初始化 projects/<project-id>/ 目录树与 project.json
  ├─ forge_approve ──► DSH tools/pre-execute ask → ForgeService.approve（限时、一次性 nonce、绑定 taskHash）
  │                  └─ 审批持久化到 SQLite approvals（仅存 nonce 哈希），执行时事务原子消费
  ├─ forge_run ──► ForgeService.run ──► runReadyTasks
  │     ├─ ResourceScheduler 项目/全局额度 → WorkspaceWriteLocks 项目写锁 → 健康/输入校验/授权
  │     ├─ 默认：dsh-native → ctx.subagents.startActivation（当前父 Agent 下的 DSH 托管子智能体）
  │     └─ 覆盖：按 role 注册的外部 Adapter.execute/verify
  │     └─ 输出封装 forge.task.output + artifact_contract；产物内容默认外置到 artifactDirectory/artifact_files
  ├─ forge_status / forge_cancel / forge_report / forge_evidence ──► ForgeService（同一 workflowId 的持久化事实）
  │     └─ evidence：append/list/search/retrieve/verify/revisions/import-craft
  ├─ forge_craft_*（内置 Craft）：explore/checkpoint/run/requirements/spec/plan/edit/test/review/evidence/mode/gate/task
  ├─ forge_knowledge / forge_ui ──► KnowledgeBase / 离线 HTML 仪表盘
  ├─ forge_rea ──► 策略 → 宿主 reaAuthorizer/默认只读授权 → ReaEngine 本地/提供器路由（按当前 Agent 健康、超时、取消）
  │                  └─ 自动发现已安装 dsh-rea-workbench 的 mcp__rea__* 工具，能力域映射 + input.tool 选择
  │
  ├─ forge action=policy  ──► 决策（ALLOW / DENY / REQUIRE_APPROVAL）；模型面拒绝签发审批
  ├─ forge action=task    ──► 状态机（15 状态）→ 追加带 envelope 的事件审计
  ├─ forge action=evidence──► 校验证据契约 → 返回规范化记录
  ├─ forge action=adapter ──► 清单校验 / 生命周期推进（不执行）
  └─ forge action=report  ──► 校验 → 渲染 JSON / Markdown
```

旧契约工具 `forge` 的路径不启动子进程或网络请求。编排工具默认把任务交给当前 DSH 会话下的托管子智能体执行；研究/规划、审查、证据分析角色使用只读预设，其他角色沿用当前 DSH 预设和父模型路由。插件自身不内置 Ghidra/JADX/Frida/Playwright 等外部应用适配器，也不把未注册执行器或未完成子智能体的结果当作成功。宿主仍可按 `role` 注册外部 Adapter 覆盖原生执行。

## 4. 预设结构

```
preset forge-readonly（order 31）
  agent-instructions · time-context
  tool-fs（read=true, readImage=false, write/edit/applyPatch=false）
  tool-fs-search · tool-todo · tool-ask-user

preset forge（order 30）
  persona（内置 Craft 引擎 + 编排工具 + 任务分类：A 逆向 / B 复刻 / C 两者）
  agent-instructions · time-context
  bash|pwsh · fs · fs-search · jobs · web
  skill-filesystem（用户技能 + 可选产品随包技能，均 !!js 解析且失败不抛错）
  skill · goal · ask-user · todo
  compaction（compaction-basic · command-compact · tool-result-pruner）
```

## 5. 部署视图

- 一个 bundle，一个 patch 文件，插入主预设、只读预设与 Host 插件行。
- DSH 兼容范围由 `engines.dsh: ^0.4.1-alpha.1` 约束（v1.6.1 已在桌面 DSH 0.4.1-alpha.1 实测加载）；不在范围内的宿主会拒绝加载并返回 `incompatible-version`。
- Forge 内置 Craft 引擎工具默认注册；外部产品包是可选增强，缺任一个预设仍可挂载。
- 无后台进程、无端口监听、无定时任务。
- 编排工作流默认持久化到 `$DSH_HOME/forge/forge.db`（schema v7：approvals、knowledge/FTS5、artifact_files）；数据库在首个工作流工具调用时惰性打开，卸载时等待活动执行落盘后关闭。ForgeService 默认把产物内容写到独立 artifacts 目录，数据库只保留引用；直接构造 ForgeStore 且未传 artifactDirectory 时保留 BLOB 兼容。
- 项目工作区通过 `workspaceRoot` 配置后启用；`ProjectWorkspace` 负责目录树、`project.json`、`original/` 只读、路径沙箱与临时写入+fsync+哈希校验+原子改名。它不替代 OS 级隔离。
- Runtime 执行前按“资源额度 → 项目写锁（写阶段）→ healthCheck → 输入 JSON Schema/钩子 → 授权”顺序约束，输出后先做输出 Schema/钩子校验再调用 verify；验证后可由宿主注入 `independentVerify`；`collectArtifacts` 额外产物与任务完成同事务登记，`shutdownAll` 的清理结果写入可观测报告并可追加到事件审计。额度与串行机制是进程内实现。
- 可观测关联：工具入口为每次调用生成请求关联 ID；`forge_plan` 把工作流 `correlationId` 持久化到计划、任务状态与 `workflow.created`，Runtime execution 同时携带工作流关联与本次调用的 `requestCorrelationId`；artifact、evidence、checkpoint 事件从任务/工作流上下文回溯该 ID，报告输出同一 ID。存在输入绑定的任务输出封装为 `forge.task.output`，`inputs` 固定证据绑定摘要/证据 id、规格引用、计划 revision 与构建合同哈希，`artifact_contract` 给出生产器、输入、输出/产物哈希、验证、Craft 合同与可复核 digest；完成状态和 `task.finished` 记录 `artifactContractDigest`。
- 证据检索按精确字段 → 标签 → 全文 → 关系图 → 可选向量 Provider 分层；向量未配置时明确降级，不是运行依赖。
- 策略动作带显式 L0–L5 `risk_level`，`decide({maxRiskLevel})` 可施加等级上限；审批绑定动作、参数与一次性 nonce，持久化在 SQLite approvals。
- DSH 兼容范围由 `package.json.engines.dsh` 固定（本版 `^0.4.1-alpha.1`）；内置 `rea-workbench` 提供器按调用 Agent 解析 MCP 工具，默认只读授权，写/系统工具需要宿主 `reaAuthorizer` 与工作台门禁。`autoReaTools:false` 或自定义 `reaProviders`/`reaEngine` 可覆盖。
- 安全边界：策略/审批/只读预设/路径门禁是应用层决策，不是通用沙箱；真正隔离由宿主、OS、容器或独立工作区提供。
