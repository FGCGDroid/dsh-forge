# USER GUIDE（用户指南）

## 1. 这是什么

`dsh-forge` 是**合集层**：它不实现逆向分析，也不实现净室复刻，
而是把两个产品放进同一个会话，并提供一套共享契约（Schema、任务状态机、策略、报告）以及统一编排入口（Planner / PlanValidator / DurableStore / Runtime）。

- 逆向分析 → `dsh-rea-workbench`
- 净室复刻 → `dsh-craft-anything-mode`
- 本插件 → 合集预设 + 只读规划/审查预设 + 旧 `forge` 契约工具 + 7 个编排工具（`forge_plan / run / status / approve / cancel / report / evidence`）+ Shared Core

## 2. 安装

```bash
cd dsh-forge
npm run fetch-vendors      # 从 GitHub 拉两个产品到 vendor/
npm run validate:patch     # 校验预设结构
npm test                   # 跑测试
pnpm add link:<本目录绝对路径>
```

装完**重启 DSH**，新建会话时模式选择器里会出现 **深锻·合集**。

两个产品可选：缺任一个，预设仍能挂载，只是对应能力不存在。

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

需要把目标落成可执行计划时，使用统一编排工具：

```jsonc
{ "goal": "分析样本的协议解析路径", "mode": "rea", "acceptance": ["产出带证据与限制的报告"] }
// 上面传给 forge_plan；返回 workflowId / planId / tasks

// 1) 由 DSH 审批确认后为工作流任务签发 adapter.execute 审批
{ "workflowId": "..." }   // forge_approve
// 2) 启动 Runtime（立即返回 running）
{ "workflowId": "..." }   // forge_run
// 3) 查询真实状态 / 请求取消 / 生成编排报告
{ "workflowId": "..." }   // forge_status / forge_cancel / forge_report
```

如果当前 DSH 提供 `subagents` 服务（已在 DSH 0.4.1-alpha.1 验证），`apply()` 会自动注册 `dsh-native`，`forge_run` 直接在当前会话下启动托管子智能体执行任务，**不需要先注册外部 Adapter 或启动外部应用**；`research / architect / reviewer / evidence-analyst` 默认使用只读的 `forge-readonly` 预设，缺失时拒绝启动，其他角色沿用当前 DSH 预设和模型。宿主仍可按 `role` 调用 `dshForge.registerAdapter(name, adapter)` 注册可信外部 Adapter，注册后会优先于 `dsh-native`。若宿主没有 `subagents` 服务且没有注册 Adapter，任务会失败，不会假装执行。工作流状态持久化在 `$DSH_HOME/forge/forge.db`。

证据需求通过 `forge_plan` 的 `requiredEvidence` 声明；证据不足时 spec/build/check/review/deliver 阶段在 adapter 执行前失败并进入 `needs_replan`。用 `forge_evidence` 追加证据（`supersedes` 写新 revision）；被计划绑定的证据变化或过期时，后续受门禁阶段进入 `SPEC_STALE`。修正后使用 `forge_plan` 的 `replanOf + replanReason` 建新 revision，旧计划保留。每次工具调用都会生成请求关联：工作流 `correlationId` 写入计划、任务、执行、产物、事件和报告；单次调用响应另带 `requestCorrelationId`。任务成功输出 artifact 封装 `inputs.evidenceBindingDigest / specRef / planRevision` 与 `output`，把结果绑定到输入证据版本和规格 revision。

Craft 项目已有 `investigation/evidence.jsonl` 时，可用 `forge_evidence` 的 `action=import-craft` 并传 `projectId`/`workflowId` 与 `root` 导入；重复导入同一 id 会跳过。报告包含失败/阻塞项、证据来源与 limitations、已验证/未验证项和残余风险。

## 4. 常见问题

**Q：`forge task` 会不会真的跑任务？`forge_run` 呢？**
旧 `forge action=task` 只记录状态迁移并写审计；新的 `forge_run` 会启动统一 Runtime，只执行属于该计划的任务。默认由 DSH 原生 `dsh-native` 在当前会话下启动托管子智能体完成实际工作（每个任务仍需先由 `forge_approve` 确认）；如果宿主按 `role` 注册了外部 Adapter，则优先用该 Adapter。

**Q：为什么 `project.init` 总被要求审批？**
它是写操作且已登记为需审批动作。审批只能由受信宿主签发；模型面旧的 `forge action=policy input.kind=grant` 已返回 `POLICY_HOST_ONLY`。工作流使用 `forge_approve`（经 DSH 用户确认）签发绑定任务参数的一次性审批，参数一变即失效。

**Q：报告为什么没有风险总分？**
规格明确禁止"用缺乏依据的总分掩盖风险"。报告给的是每条 finding 的严重度 + 证据状态。

**Q：能导出 HTML / SARIF 吗？**
不能。传了会直接报错。规格把这两种格式列为"条件成熟后再增加"。

**Q：适配器能跑吗？**
插件不内置 Ghidra/JADX/Frida/Playwright 等外部适配器实现，`forge adapter list` 仍显示五个 `not-implemented`。编排 Runtime 默认使用 DSH 原生托管子智能体（不启动外部应用），也可由宿主按 `role` 注册外部 Adapter 覆盖；外部清单登记 ≠ 可用。

**Q：它隔离我的样本吗？**
不。它不是沙箱；策略只是决策层。真正的隔离要由宿主、操作系统或容器提供（隔离构建适配器另见 `CONTAINER_BUILD.md`）。

## 5. 命令行

```bash
node src/cli/index.mjs doctor            # 环境检查
node src/cli/index.mjs schema            # 枚举
node src/cli/index.mjs policy check X     # 策略判定
node src/cli/index.mjs adapter list      # 适配器状态
```

`rea ...` / `craft ...` 子命令会**明确失败**并告诉你归属哪个仓库——
本插件不冒充产品 CLI。

## 6. 限制

见 `docs/RELEASE_CHECKLIST.md` §5。最重要三条：
不是沙箱；不内置外部应用适配器（默认由 DSH 原生托管子智能体执行，外部 Adapter 可选）；旧 `forge` 契约工具使用进程内状态，而编排工作流工具使用 SQLite 持久化。
