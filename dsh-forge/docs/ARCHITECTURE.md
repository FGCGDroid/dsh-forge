# ARCHITECTURE（架构）

## 1. 在 DSH 里的位置

```
DSH Host / Agent Runtime
        │
        ├── dsh-rea-workbench（逆向分析产品，独立仓库）
        ├── dsh-craft-anything-mode（净室复刻产品，独立仓库）
        └── dsh-forge（本插件 = 合集层）
                ├── 预设 forge「深锻·合集」与 forge-readonly「只读（规划/审查）」
                ├── 旧契约工具 forge（7 个动作，兼容保留，进程内状态）
                ├── ForgeService 单例（Planner / PlanValidator / ForgeStore / Runtime / AdapterRegistry）
                ├── 编排工具 forge_plan / forge_run / forge_status / forge_approve / forge_cancel / forge_report / forge_evidence
                └── Shared Core + Security Core
```

本插件**不复制**两个产品的代码，也不改写它们的 patch 行。
主预设提供人设、工具行和三处技能目录；只读预设仅提供文件读取/搜索与任务清单，供研究/规划、审查、证据分析子智能体使用。

## 2. 组件与依赖方向（规格 §9.3）

```
index.js ──► src/cli, src/core, src/security, src/adapters, src/reports
   │
   └─ src/orchestration/forge-service.js ──► planner / plan-validator / core/durable-store / orchestration/runtime
   │
   ├─ src/core/schema.js     六类实体（无依赖）
   ├─ src/core/task.js       状态机（只依赖 schema 的枚举）
   ├─ src/security/policy.js 策略（无依赖）
   ├─ src/security/paths.js  路径边界（只依赖 node:fs / node:path）
   ├─ src/security/limits.js 配额与超时（无依赖）
   ├─ src/security/untrusted.js 不可信内容（无依赖）
   ├─ src/security/audit.js  审计（依赖 logging）
   ├─ src/logging/logger.js  日志与脱敏（无依赖）
   ├─ src/errors.js          错误分类（无依赖）
   ├─ src/adapters/registry.js 适配器清单（依赖 core/schema 的枚举）
   ├─ src/adapters/declared.js §7.3 声明（全部 not-implemented）
   └─ src/reports/report.js  报告（依赖 core/schema）
```

规则（规格 §9.3）：

- 业务模块依赖接口，不依赖具体适配器实现 → 本插件没有 `require('./adapters/jadx')` 之类。
- Security Core 不依赖产品业务逻辑 → `src/security/*` 不 import 任何产品。
- 报告模块只读标准化数据，不调用分析工具 → `report.js` 只吃实体对象。

## 3. 数据流

```
用户请求
  │
  ├─ forge_plan ──► ForgeService.plan ──► planGoal → evidenceBinding → validatePlan → submitPlan → ForgeStore（SQLite）
  ├─ forge_approve ──► DSH tools/pre-execute ask → ForgeService.approve（限时、一次性 nonce、绑定 taskHash）
  ├─ forge_run ──► ForgeService.run ──► runReadyTasks
  │     ├─ 默认：dsh-native → ctx.subagents.startActivation（当前父 Agent 下的 DSH 托管子智能体）
  │     └─ 覆盖：按 role 注册的外部 Adapter.execute/verify
  ├─ forge_status / forge_cancel / forge_report / forge_evidence ──► ForgeService（同一 workflowId 的持久化事实；支持 Craft 证据桥 import-craft）
  │
  ├─ forge action=policy  ──► 决策（ALLOW / DENY / REQUIRE_APPROVAL）；模型面拒绝签发审批
  ├─ forge action=task    ──► 状态机（15 状态）→ 追加带 envelope 的事件审计
  ├─ forge action=evidence──► 校验 §5.3 四状态 → 返回规范化记录（落盘由产品包做）
  ├─ forge action=adapter ──► 清单校验 / 生命周期推进（不执行）
  └─ forge action=report  ──► 校验 → 渲染 JSON / Markdown
```

旧契约工具 `forge` 的路径不启动子进程或网络请求。编排工具默认把任务交给当前
DSH 会话下的托管子智能体执行；研究/规划、审查、证据分析角色使用只读预设，其他角色沿用当前 DSH 预设和父模型路由。插件自身
不内置 Ghidra/JADX/Frida/Playwright 等外部应用适配器，也不把未注册执行器或未完成
的子智能体结果当作成功。宿主仍可按 `role` 注册外部 Adapter 覆盖原生执行。

## 4. 预设结构

```
preset forge-readonly（order 31）
  agent-instructions · time-context
  tool-fs（read=true, readImage=false, write/edit/applyPatch=false）
  tool-fs-search · tool-todo · tool-ask-user

preset forge（order 30）
  persona（任务分类：A 逆向 / B 复刻 / C 两者）
  agent-instructions · time-context
  bash|pwsh · fs · fs-search · jobs · web
  skill-filesystem（用户技能 + 两个产品随包技能，均 !!js 解析且失败不抛错）
  skill · goal · ask-user · todo
  compaction（compaction-basic · command-compact · tool-result-pruner）
```

## 5. 部署视图

- 一个 bundle，一个 patch 文件，插入主预设、只读预设与 Host 插件行。
- 两个产品为可选依赖：缺任一个，预设仍可挂载，只是对应能力不存在。
- 无后台进程、无端口监听、无定时任务。
- 编排工作流默认持久化到 `$DSH_HOME/forge/forge.db`；数据库在首个工作流工具调用时惰性打开，卸载时等待活动执行落盘后关闭。
- Runtime 执行前调用 Adapter `healthCheck`，验证后可由宿主注入 `independentVerify`；`collectArtifacts` 额外产物与任务完成同事务登记，`shutdownAll` 的清理结果写入可观测报告并可追加到事件审计。
- 可观测关联：工具入口为每次调用生成请求关联 ID；`forge_plan` 把工作流 `correlationId` 持久化到计划、任务状态与 `workflow.created`，Runtime execution 同时携带工作流关联与本次调用的 `requestCorrelationId`；artifact、evidence、checkpoint 事件从任务/工作流上下文回溯该 ID，报告输出同一 ID。任务输出 artifact 在存在绑定时封装为 `forge.task.output`，其中 `inputs` 固定输入证据摘要、规格引用与计划 revision。
