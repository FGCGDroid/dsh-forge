# USER GUIDE（用户指南）

## 1. 这是什么

`dsh-forge` 是 **Forge 2.0 对齐中的单体核心 + 多 Agent 执行 + 内置 Craft 引擎 + REA 本地能力 + 统一编排与共享证据/安全底座**。

- **内置 Craft 引擎**：需求/规格/计划/编辑/测试/评审/证据/模式/G1–G5/检查点/任务/流水线，作为 `forge_craft_*` 工具默认可用，不要求安装外部 Craft 插件。
- **REA 本地能力**：triage、结构元数据、版本比较、许可证声明、HAR 摘要等（详见边界；完整 REA 能力仍依赖实际提供器）。
- **统一编排**：`forge_plan / run / status / approve / cancel / report / evidence`，默认由 DSH 托管子智能体执行，SQLite 持久化并支持审批持久化、checkpoint 恢复、请求关联。
- **可选外部产品**：`dsh-rea-workbench` / `dsh-craft-anything-mode` 仍可安装作为增强或旧入口，但不是 Forge 的硬依赖。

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
3. 需求 → 规格 → 计划 → 观测证据 → 构建 → 检查 → 收敛。
4. `forge_craft_gate` 只读评估 G1–G5；全部通过后 `forge_craft_checkpoint action=record` 标记测试通过。
5. `forge_craft_run` 的收敛阶段会自动运行门禁；缺失/失败都会 blocked。

`craft_gate` 依据 `craft.json`、`spec.md`、`investigation/evidence.jsonl`、`capture/`、`checks/` 的磁盘事实；缺失、损坏或无法判定不算通过。`craft_spec write` 要求模式已锁、经过策略判定，并拒绝越界、受保护文件与只读目标目录写入。详见 `docs/ARCHITECTURE.md` 与 `docs/FORGE_2_ACCEPTANCE.md`。

### 证据、审批、工作区

- 证据：`forge_evidence` 支持 `append / list / search / retrieve / verify / revisions / import-craft`。`retrieve` 按精确字段→标签→全文→关系图→可选向量 Provider 分层；未配置向量时明确降级。
- 证据需求：`forge_plan` 的 `requiredEvidence` 声明；证据不足进入 `needs_replan`，绑定证据变化/过期进入 `SPEC_STALE`；用 `replanOf + replanReason` 创建新 revision。
- 审批：`forge_approve` 签发的审批写入 SQLite（仅存 nonce 哈希），执行时事务消费一次，服务重启后未消费审批仍可用，已消费/过期不可重放。
- 请求关联：工作流 `correlationId` 写入计划、任务、执行、产物、事件与报告，单次调用响应带 `requestCorrelationId`；任务输出 artifact 带 `inputs.evidenceBindingDigest / specRef / planRevision` 与 `output`。
- 工作区：配置 `workspaceRoot` 后 `forge_plan` 初始化 `forge-data/projects/<id>/` 目录树与 `project.json`；`ProjectWorkspace` 提供 `original/` 只读、路径沙箱与原子写入。未配置时保持原有 SQLite 行为。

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
插件不内置 Ghidra/JADX/Frida/Playwright 等外部应用适配器；编排默认使用 DSH 原生托管子智能体，也可由宿主注册外部 Adapter。外部清单登记 ≠ 可用；完整 REA 外部提供器需要单独验收。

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

不是沙箱；完整 REA 能力、Knowledge/UI、Craft 完整 Build 工作区接线与默认工作区外置产物仍在后续阶段；旧 `forge` 契约工具使用进程内状态，编排工作流工具使用 SQLite 持久化。完整逐节差异见 `docs/FORGE_2_ACCEPTANCE.md`。
