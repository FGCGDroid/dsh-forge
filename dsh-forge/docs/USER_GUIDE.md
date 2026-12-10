# USER GUIDE（用户指南）

## 1. 这是什么

`dsh-forge` 是**合集层**：它不实现逆向分析，也不实现净室复刻，
而是把两个产品放进同一个会话，并提供一套共享契约（Schema、任务状态机、策略、报告）。

- 逆向分析 → `dsh-rea-workbench`
- 净室复刻 → `dsh-craft-anything-mode`
- 本插件 → 合集预设 + `forge` 工具 + Shared Core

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

## 4. 常见问题

**Q：`forge task` 会不会真的跑任务？**
不会。它只记录状态迁移并写审计。执行由产品包负责。

**Q：为什么 `project.init` 总被要求审批？**
它是写操作且已登记为需审批动作。用 `forge action=policy input.kind=grant` 签发一次性审批，
参数一变审批即失效。

**Q：报告为什么没有风险总分？**
规格明确禁止"用缺乏依据的总分掩盖风险"。报告给的是每条 finding 的严重度 + 证据状态。

**Q：能导出 HTML / SARIF 吗？**
不能。传了会直接报错。规格把这两种格式列为"条件成熟后再增加"。

**Q：适配器能跑吗？**
都不能。`forge adapter list` 会显示五个 `not-implemented`。登记 ≠ 可用。

**Q：它隔离我的样本吗？**
不。它不是沙箱。真正的隔离要由宿主、操作系统或容器提供。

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
不是沙箱、适配器全未实现、无持久化。
