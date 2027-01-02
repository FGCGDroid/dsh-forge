<div align="center">

<img src="dsh-forge/icon.svg" width="96" alt="深锻 dsh-forge" />

# 深锻 · dsh-forge

**在同一个会话里：先弄清它是怎么工作的，再照着重建一份。**

证据链可执行 · 边界靠代码 · 内置 Craft 引擎与统一编排

<br />

![mode](https://img.shields.io/badge/mode-forge-0ea5e9?style=flat-square)
![version](https://img.shields.io/badge/version-1.7.0-0ea5e9?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)
![node](https://img.shields.io/badge/node-%E2%89%A522-339933?style=flat-square)
![deps](https://img.shields.io/badge/runtime%20deps-0-64748b?style=flat-square)
![tests](https://img.shields.io/badge/tests-442%20passing-22c55e?style=flat-square)


</div>

<div align="center">

<img src="docs/demo/demo.svg" width="880" alt="深锻 dsh-forge 真实运行：非法证据被拒、跳步被拒、未登记动作 DENY、审批改参数失效、报告渲染" />

<sub><b>真实 stdout 逐行回放</b> —— `node examples/run-demo.mjs` 的原样输出，不是示意动画。<br/>
[原始日志](docs/demo/run-demo.log) 与渲染脚本 `dsh-forge/scripts/render-demo-svg.mjs` 都在仓库里，可一键复现。</sub>

</div>

---

## 01 · 为什么需要一层"合集"

让 AI 分析一个软件、再照着复刻，最常见的失败不是"写不出来"，而是**说不清**：

```diff
- 一次扫描 → 一份报告        → 结论没有证据链，三天后无人能复核
- "看起来是这样"直接开写     → 猜测被写成事实，出错找不到源头
- 让模型"注意安全"          → 提示词不是边界，换个说法就过去了
- 两个工具各干一半          → 分析结论与重建实现之间没有交接物
```

`深锻` 只做四件事，每件都在代码里：

```diff
+ 证据分四态，每态有强约束    → "猜的"写不进 OBSERVED
+ 任务状态机 15 态，跳步即拒  → 失败传播、取消确认、超时与重规划有明确状态
+ 工具显式注册，未登记即 DENY → 策略自身出错也 DENY（失败关闭）
+ 写操作绑定审批摘要          → 参数一改，旧审批立即作废
```

## 02 · 三根支柱

<table>
<tr>
<td width="33%" valign="top">

### 证据纪律<br/>可执行

证据只有四种状态：

`OBSERVED` · `DERIVED` · `INFERRED` · `UNKNOWN`

每一种都有**写不进去**的反例。

报告里每条 finding 必须挂**真实存在**的证据 id；**不给风险总分**。

</td>
<td width="33%" valign="top">

### 默认拒绝<br/>失败关闭

未登记动作 → `DENY`
策略异常 → `DENY`
无网络能力却要外联 → `DENY`
写操作无审批 → `REQUIRE_APPROVAL`

审批 = `sha256(action + 参数)` + 一次性 nonce；任务参数变化即失效。

</td>
<td width="33%" valign="top">

### 一份契约<br/>跨引擎与执行体

`Project` `Task` `Run`
`Evidence` `Artifact` `Report`

显式 `schema_version`，主版本不符即拒。

分析侧的证据与复刻侧的规格，用同一套 ID 交接。

</td>
</tr>
</table>

## 03 · 契约长什么样

```jsonc
// INFERRED 必须同时给出：推测依据 + 替代解释 + 验证建议
{
  "schema_version": "1.0",
  "id": "ev-000007",
  "status": "INFERRED",
  "claim": "它在启动时向 telemetry.example 上报设备指纹",
  "inference_basis": "Smali 里 TelemetryClient.report() 被 Application.onCreate 调用",
  "alternatives": ["可能只在崩溃路径触发", "可能被远端开关关闭"],
  "verification": ["抓启动期 DNS 解析", "断网后观察上报队列是否重试"],
  "limitations": ["未在真机验证"]
}
```

```js
// 少任何一项，都写不进去
evidence({ status: 'INFERRED', claim: '它有后台上报' })
// ✗ INFERRED 必须说明 inference_basis
// ✗ INFERRED 必须列出 alternatives
// ✗ INFERRED 必须给出 verification
```

## 04 · 架构

```mermaid
flowchart TB
    subgraph S["会话 · 深锻·合集预设"]
        P["persona<br/>先定任务类型"]
        T["forge 工具<br/>7 个动作"]
    end

    subgraph CORE["Shared Core"]
        SC["schema<br/>核心实体 + Knowledge"]
        TK["task<br/>15 态状态机"]
        RP["report<br/>JSON / Markdown"]
    end

    subgraph SEC["Security Core"]
        PO["policy<br/>默认拒绝"]
        AP["approval<br/>摘要绑定"]
        PA["paths / limits / resources / untrusted<br/>路径 · 配额 · 锁 · 注入"]
        AU["audit + logging<br/>审计 · 脱敏"]
    end

    subgraph AD["Adapter / REA 接入"]
        R["registry<br/>声明清单 / 生命周期"]
        D["ToolExecutor · Runtime · dsh-native<br/>JSON Schema · 审批 · 验证 · Artifact Contract"]
    end

    R1["forge_rea<br/>本地分析 / 提供器路由"]
    R2["forge_craft_*<br/>Requirements→…→Deliver"]

    P --> T
    T --> SC & TK & RP
    T --> PO & AU
    PO --> AP
    D --> R
    R1 -.工具由各自 bundle 提供.-> S
    R2 -.工具由各自 bundle 提供.-> S

    style S fill:#0f172a,color:#e2e8f0
    style CORE fill:#1e293b,color:#e2e8f0
    style SEC fill:#312e81,color:#e2e8f0
    style AD fill:#3f1d1d,color:#fee2e2
```

旧契约工具路径不启动子进程或发起网络请求；编排 Runtime 在当前 DSH 提供 `subagents` 服务时，
默认把每个任务交给当前会话下的 DSH 托管子智能体执行（沿用当前预设、工具与模型）。
插件不内置 Ghidra / JADX / Frida / Playwright 等执行器；宿主仍可按 `role` 注册外部 Adapter 覆盖执行，
或通过 `reaProviders` + `reaAuthorizer` 接入 REA 提供器。内置 Craft 引擎提供 `forge_craft_*` 与 11 阶段流水线，
Knowledge/UI 与默认外置产物自 v1.6.0 接线，v1.6.1 起固定 DSH 版本范围并自动接入 REA MCP 工具。v1.7.0 增加可选跨进程工作区锁、受控写入 fencing 与持久化费用预算。

## 05 · 30 秒跑起来

```bash
git clone https://github.com/FGCGDroid/dsh-forge.git
cd dsh-forge/dsh-forge

node examples/run-demo.mjs   # 不装 DSH 也能跑：非法证据被拒 → 跳步被拒 → DENY → 审批失效 → 报告
npm run check                # 结构 + 技能目录预检 + 环境 + 442 项测试

# 重新生成上面那张演示图（两步：抓真实输出 → 渲染 SVG）
node examples/run-demo.mjs > ../docs/demo/run-demo.log
node scripts/render-demo-svg.mjs
```

装进 DSH：

```bash
node scripts/fetch-vendors.mjs   # 从 GitHub 拉两个产品（不读本机任何插件目录）
pnpm add link:<本目录绝对路径>
```

重启 DSH → 新建会话 → 选 **深锻·合集**。

或者直接用发布包：

```bash
# 从 Releases 下载 dsh-forge-1.7.0.tgz 后
pnpm add file:C:/path/to/dsh-forge-1.7.0.tgz
```

包的 SHA-256 校验文件随 GitHub Release 一同发布。变更内容见 [发布说明](dsh-forge/docs/RELEASE_NOTES.md)。

## 06 · 能力矩阵

| 层 | 有 | 没有（明确不宣称） |
|---|:--|---|
| 契约 | ✅ 6 类实体 · 8 份 JSON Schema · 版本兼容判定 | — |
| 状态机 | ✅ 15 态 · 严格迁移表 · 终态不可迁 · 失败传播/阻塞 · 取消确认 · 超时 · 重试退避 · 重规划 · executionId fencing | — |
| 编排 | ✅ PlanValidator · DurableStore（SQLite v7） · Runtime · ForgeService · 7 个编排工具 + `forge_knowledge/forge_ui/forge_rea` · 13 个内置 `forge_craft_*` 工具 · G1–G5 门禁 · 11 阶段流水线 · Craft 自动构建合同/BuildWorkspace · Knowledge/FTS5 · 离线 UI · Evidence 分层检索 · 统一 Adapter JSON Schema · 跨引擎 Artifact Contract · 审批持久化 · 项目工作区/默认产物外置 · 事件信封与请求 correlationId 全链路 · 当前 checkpoint 一致性恢复 · REA workbench MCP 自动提供器 | ❌ 完整事件重放与历史 checkpoint 回滚；REA 写/系统工具仍需宿主授权与工作台门禁，真实目标外部结果未逐项验收 |
| 安全 | ✅ 默认拒绝 · L0–L5 风险映射/上限 · 审批 taskHash/nonce/一次性 · 角色只读预设 · 不可信数据边界 · 路径边界 · 可选 SQLite 跨进程租约与受控写入 fencing · 可选费用预算 · 审计 | ❌ 通用 OS 沙箱；容器适配器需显式接入 |
| 报告 | ✅ JSON / Markdown · 十一项内容 · 证据引用校验 · 失败/阻塞项 · 证据来源与 limitations · 已验证/未验证/残余风险 | ❌ HTML / SARIF |
| 适配器 | ✅ DSH 原生子智能体（`dsh-native`）· ToolExecutor/Runtime/REA 桥可选输入输出 Schema · 外部 Adapter 按 role 注册覆盖 · 已安装 dsh-rea-workbench 的 `mcp__rea__*` 自动提供器 · REA 提供器注册/注销/健康/授权 · `engines.dsh: ^0.4.1-alpha.1` | ❌ 内置 Ghidra/JADX/Frida/Playwright 等外部实现；JSON Schema 仅受支持子集 |
| CLI | ✅ `doctor` `schema` `policy check` `adapter list` | ❌ `rea` / `craft` 子命令（属产品，明确失败） |

## 07 · 它挡不住什么

> 一份 README 的价值，一半在于敢写清边界。

| # | 做不到 | 谁来做 |
|---|---|---|
| 1 | 不是沙箱：没有容器、低权限账户、cgroup | 宿主 / OS / 容器 |
| 2 | 不拦模型：绕开 `forge` 直接用 fs/shell 工具 | 宿主的工具策略 |
| 3 | 本地只做有界元数据解析、不执行样本，但不保护外部反编译器/动态分析进程 | 宿主 / 隔离环境 |
| 4 | 不内置外部应用适配器：默认执行者是 DSH 托管子智能体；外部分析由宿主显式注册 Adapter 或 REA 提供器并承担权限责任 | DSH 宿主预设 / 宿主注册提供器 |
| 5 | 资源额度默认进程内；可选 SQLite 跨进程租约和受控写入 fencing，直接文件写入仍需隔离 | 宿主权限与隔离环境 |
| 6 | 完整历史事件重放/自动历史 checkpoint 回滚、真实模型与外部分析服务验收、默认真实 Docker 接入未完成或有环境前提 | 后续版本 / 目标部署环境 |

`docs/SECURITY_POLICY.md` 与 `docs/THREAT_MODEL.md` 逐条写了"谁负责挡"。

## 08 · 当前状态

| 项 | 状态 |
|---|---|
| 测试 | ✅ 442 项，包含调度、证据、安全、工作区、跨进程锁与费用预算回归 |
| 结构校验 | ✅ 主预设 16 行 + 只读预设 6 行 · 三个 `!!js` 表达式零抛错 |
| 平台 | ✅ Windows 11 x64 实测 + GitHub Actions Windows/Ubuntu Node 22/24 与真实容器作业（发布前复跑）· ⬜ macOS 未验证 |
| 与真实会话联调 | ✅ DSH 0.4.1-alpha.1 真实 `SubagentRuntime` 宿主级冒烟（原生子智能体执行 REA 5/5 任务，测试模型响应）；DSH 0.4.0-rc.1/rc.2 原有宿主冒烟通过；真实模型/外部分析适配器未验证 |
| 演示素材 | ✅ `docs/demo/demo.svg`（真实 stdout 逐行回放，可复现） |

## 09 · 文档

| 文件 | 内容 |
|---|---|
| [BASELINE_AUDIT](dsh-forge/docs/BASELINE_AUDIT.md) | 功能 / 依赖 / 权限 / 测试基线 + 未验证项 |
| [THREAT_MODEL](dsh-forge/docs/THREAT_MODEL.md) | 资产、攻击面、缓解、责任划分 |
| [ARCHITECTURE](dsh-forge/docs/ARCHITECTURE.md) | 组件、依赖方向、数据流 |
| [SECURITY_POLICY](dsh-forge/docs/SECURITY_POLICY.md) | 实际执行的策略与"做不到的事" |
| [ADAPTER_SDK](dsh-forge/docs/ADAPTER_SDK.md) | 清单字段、生命周期、接入步骤 |
| [TEST_PLAN](dsh-forge/docs/TEST_PLAN.md) | 测试分层与 SEC 用例对照 |
| [FORGE_2_ACCEPTANCE](dsh-forge/docs/FORGE_2_ACCEPTANCE.md) | FORGE 2.0 逐节实现/边界/外部验收项 |
| [RELEASE_NOTES](dsh-forge/docs/RELEASE_NOTES.md) | 各版本变更、迁移与边界说明 |
| [PROCESS_LOCKS](dsh-forge/docs/PROCESS_LOCKS.md) | 跨进程租约与受控写入 |
| [EXECUTION_BUDGET](dsh-forge/docs/EXECUTION_BUDGET.md) | 费用预算配置与对账 |
| [RELEASE_CHECKLIST](dsh-forge/docs/RELEASE_CHECKLIST.md) | 发布门禁、平台矩阵、回滚 |
| [USER_GUIDE](dsh-forge/docs/USER_GUIDE.md) | 安装、首次使用、FAQ |
| [CONTRIBUTING](dsh-forge/docs/CONTRIBUTING.md) | 开发环境、PR 流程、代码约定 |

## 10 · 配套产品

两者各自独立安装，本仓库**不复制**它们的代码：

| 产品 | 仓库 | 职责 |
|---|---|---|
| REA Workbench | [FGCGDroid/rea-workbench](https://github.com/FGCGDroid/rea-workbench) | 文件识别 · 静态分析 · 证据链 · 工作台 |
| Craft Anything Mode | [FGCGDroid/dsh-craft-anything-mode](https://github.com/FGCGDroid/dsh-craft-anything-mode) | Study · Spec · Build · Check |

<div align="center">
<br />

**MIT © FGCGDroid**

<sub>上面的演示图由真实 stdout 渲染（`docs/demo/run-demo.log` → `docs/demo/demo.svg`），无需录屏软件即可复现。</sub>

</div>


## 深锻合集

独立 REA、Craft 与 Forge 的合集源码和安装说明见 [suite/README.md](suite/README.md)。合集版本通过 suite-v* 标签发布，根目录 Forge 的安装方式保持不变。
