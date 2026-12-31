# USER GUIDE（用户指南）

## 1. 这是什么

`dsh-forge` 是 **Forge 2.0 对齐中的单体核心 + 多 Agent 执行 + 内置 Craft 引擎 + REA 本地能力 + 统一编排与共享证据/安全底座**。

- **内置 Craft 引擎**：需求/规格/计划/编辑/测试/评审/证据/模式/G1–G5/检查点/任务/流水线，作为 `forge_craft_*` 工具默认可用，不要求安装外部 Craft 插件。
- **REA 能力矩阵**：12 个能力域；triage、static、版本比较、许可证声明、HAR 摘要与 evidence-report 为本地有界实现，Function Analysis、Xrefs/Callers/Callees、Call Graph、Deep Coverage、Feature Trace、Runtime Analysis 自动接入当前已安装 `dsh-rea-workbench` 的 `mcp__rea__*` 工具（按调用 Agent 作用域与真实工具健康检查，未注册/不健康时明确失败）。
- **统一编排**：`forge_plan / run / status / approve / cancel / report / evidence`，默认由 DSH 托管子智能体执行，SQLite 持久化并支持审批持久化、checkpoint 恢复、请求关联。
- **可选外部产品**：`dsh-rea-workbench` / `dsh-craft-anything-mode` 仍可安装作为增强或旧入口，但不是 Forge 的硬依赖。
- **知识与 UI**：`forge_knowledge` 操作 SQLite Knowledge/FTS5；`forge_ui` 渲染无脚本离线只读 HTML 仪表盘。

## 2. 安装

```bash
cd dsh-forge
npm ci --ignore-scripts --legacy-peer-deps
npm run check
pnpm add link:<本目录绝对路径>
```

装完**重启 DSH**，新建会话时选择 **深锻·合集**。不需要先安装外部 REA/Craft 产品即可使用 Forge 的契约、编排与内置 Craft 工具。

## 3. 第一次使用

1. 选 **深锻·合集** 模式。
2. 说清任务类型（逆向 / 复刻 / 两者都要）。
3. 需要契约信息时调用 `forge`：

```jsonc
{ "action": "schema" }                         // 看全部枚举
{ "action": "evidence", "input": { ... } }     // 校验一条证据
{ "action": "task", "taskId": "T1", "to": "READY" }
{ "action": "policy", "input": { "action": "project.init", "scope": "p1" } }
{ "action": "report", "format": "markdown", "input": { ... } }
```

需要把目标落成可执行计划时：

```jsonc
{ "goal": "分析样本的协议解析路径", "mode": "rea", "acceptance": ["产出带证据与限制的报告"] }
// 上面传给 forge_plan；返回 workflowId / planId / tasks

{ "workflowId": "..." }   // forge_approve（经 DSH 用户确认后签发审批）
{ "workflowId": "..." }   // forge_run（立即返回 running）
{ "workflowId": "..." }   // forge_status / forge_cancel / forge_report
```

`apply()` 在 DSH 提供 `subagents` 时自动注册 `dsh-native`；`research / architect / reviewer / evidence-analyst` 使用只读 `forge-readonly` 预设，缺失时拒绝启动。其他角色沿用当前 DSH 预设与模型。宿主仍可按 `role` 调用 `dshForge.registerAdapter(name, adapter)` 注册外部 Adapter；`unregisterAdapter` 可注销。工作流状态持久化在 `$DSH_HOME/forge/forge.db`。

### 内置 Craft 工具

默认注册 `forge_craft_explore/checkpoint/run/requirements/spec/plan/edit/test/review/evidence/mode/gate/task`。典型流程：

1. `forge_craft_task action=project-init` 建工程（或已有 `craft.json`）。
2. `forge_craft_mode action=lock mode=clean-room`（或 `deep`，需 `authorize:true` + `reason`）。
3. 流水线按 requirements → mode → study → capture → spec → plan → gates → build → check → review → deliver 评估。
4. `forge_craft_gate` 只读评估 G1–G5；全部通过后 `forge_craft_checkpoint action=record` 标记测试通过。
5. `forge_craft_run` 的 gates 阶段会自动运行门禁；缺失/失败都会 blocked。

`craft_gate` 依据 `craft.json`、`spec.md`、`investigation/evidence.jsonl`、`capture/`、`checks/` 的磁盘事实；缺失、损坏或无法判定不算通过。`craft_spec write` 要求模式已锁、经过策略判定，并拒绝越界、受保护文件与只读目标目录写入。详见 `docs/ARCHITECTURE.md` 与 `docs/FORGE_2_ACCEPTANCE.md`。

### 证据、审批、工作区

- 证据：`forge_evidence` 支持 `append / list / search / retrieve / verify / revisions / import-craft`。`retrieve` 按精确字段→标签→全文→关系图→可选向量 Provider 分层；未配置向量时明确降级。
- 证据需求：`forge_plan` 的 `requiredEvidence` 声明；证据不足进入 `needs_replan`，绑定证据变化/过期进入 `SPEC_STALE`；用 `replanOf + replanReason` 创建新 revision。
- 审批：`forge_approve` 签发的审批写入 SQLite（仅存 nonce 哈希），执行时事务消费一次，服务重启后未消费审批仍可用，已消费/过期不可重放。
- 请求关联：工作流 `correlationId` 写入计划、任务、执行、产物、事件与报告，单次调用响应带 `requestCorrelationId`；存在绑定的任务输出带 `inputs.evidenceBindingDigest / evidenceIds / specRef / planRevision / buildContractHash` 与 `artifact_contract`（生产器、输入、输出/产物哈希、验证、Craft 合同与 digest）。
- 工作区：配置 `workspaceRoot` 后 `forge_plan` 初始化 `projects/<id>/` 目录树与 `project.json`；`ProjectWorkspace` 提供 `original/` 只读、路径沙箱与原子写入。Craft 计划的 `build/check/review/deliver` 在首次准备时生成构建合同并注入 `BuildWorkspace`。
- 产物外置：ForgeService 默认把任务/检查点等产物内容写入 `workspaceRoot/artifacts` 或 `<db 目录>/forge-data/artifacts`，SQLite 只保留引用；读取时校验 SHA-256。直接 `new ForgeStore(path)` 且未传 `artifactDirectory` 时仍写入旧 BLOB。
- 资源与风险：`maxConcurrentTasks/maxProjectTasks` 控制进程内并发额度，写阶段按项目串行；策略 L0–L5 显式映射，可用 `maxRiskLevel` 限制。

### Knowledge、UI 与 REA 工具

```jsonc
{ "action": "append", "projectId": "P", "knowledge": { "schema_version": "1.0", "id": "k1", "kind": "fact", "title": "结构", "content": "...", "created_at": "..." } }
{ "action": "retrieve", "projectId": "P", "query": "结构" }
{ "action": "render", "workflowId": "..." }       // forge_ui
{ "action": "capabilities" }                      // forge_rea
{ "action": "analyze", "capability": "triage", "input": { "path": "sample.bin" } }
```

当前 DSH 已安装并启用 `dsh-rea-workbench` 时，`apply()` 自动注册 `rea-workbench` 提供器，无需手写 `reaProviders`。调用者可传 `input: { tool: "analyze_function", args: { ... } }` 或 `input.tool` 选择该能力允许的具体 MCP 工具；默认授权只放行本地模块与只读映射工具，写/系统工具（如 `observe_native_calls`）必须提供宿主 `reaAuthorizer` 并遵守工作台门禁/创造模式授权。`autoReaTools: false` 可关闭自动接入；自定义 `reaProviders` / `reaEngine` 仍可用。没有健康工具时不伪造分析，未授权返回 `REA_AUTHORIZATION_REQUIRED`。

## 4. 常见问题

**Q：`forge action=task` 会不会真的跑任务？`forge_run` 呢？**
旧 `forge action=task` 只记录状态迁移并写审计；`forge_run` 启动统一 Runtime，只执行属于该计划的任务。默认由 DSH 原生 `dsh-native` 在当前会话下执行（每个任务仍需审批）；外部 Adapter 按 `role` 注册后优先。

**Q：为什么 `project.init` 总被要求审批？**
它是写操作且登记为需审批动作。审批只能由受信宿主签发；模型面旧 `forge action=policy input.kind=grant` 返回 `POLICY_HOST_ONLY`。工作流用 `forge_approve`（经 DSH 用户确认）签发绑定任务参数的一次性审批。

**Q：报告为什么没有风险总分？**
规格禁止用缺乏依据的总分掩盖风险。报告给出每条 finding 的严重度与证据状态。

**Q：能导出 HTML / SARIF 吗？**
不能。传了会直接报错。

**Q：外部适配器能跑吗？**
插件不内置 Ghidra/JADX/Frida/Playwright 等外部应用适配器；编排默认使用 DSH 原生托管子智能体，也可由宿主注册外部 Adapter。`forge_rea` 会自动接入当前已安装的 `dsh-rea-workbench` MCP 工具，也可通过 `reaProviders` / `reaEngine` 自定义；真实外部服务仍需单独验收。外部清单登记 ≠ 可用。

**Q：它隔离我的样本吗？**
不是 OS 沙箱。净室模式、路径门禁、`original/` 只读和容器适配器提供应用层/运行时边界，但绕过插件直接使用宿主文件/网络工具不在本层控制范围；真正隔离由宿主、OS、独立工作区或容器提供（见 `SECURITY_POLICY.md`、`CONTAINER_BUILD.md`）。

## 5. 命令行

```bash
node src/cli/index.mjs doctor            # 环境检查
node src/cli/index.mjs schema            # 枚举
node src/cli/index.mjs policy check X     # 策略判定
node src/cli/index.mjs adapter list      # 适配器状态
```

`rea ...` / `craft ...` CLI 子命令尚未接入内置引擎，仍明确失败并提示归属；内置 Craft 能力目前通过 `forge_craft_*` 工具与库导出使用。

## 6. 限制

不是沙箱；资源额度/写锁是进程内而非跨进程；6 个 REA 深层能力由当前安装的 REA MCP 提供器执行，写/系统操作受宿主授权与工作台门禁约束；UI 是离线只读 HTML；JSON Schema 为受支持子集；向量检索需宿主提供 embedding Provider。旧 `forge` 契约工具使用进程内状态，编排工作流工具使用 SQLite 持久化。DSH 版本由 `engines.dsh: ^0.4.1-alpha.1` 约束。完整逐节边界见 `docs/FORGE_2_ACCEPTANCE.md`。
