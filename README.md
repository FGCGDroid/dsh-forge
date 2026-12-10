<div align="center">

# 深锻 · dsh-forge

**把「逆向分析」与「净室复刻」放进同一个会话的合集层。**

共享契约 · 证据纪律可执行 · 默认拒绝的安全边界

`DSH 0.2.x` · `Node ≥ 20` · `MIT`

</div>

---

## 它解决什么问题

你让别人（或 AI）分析一个软件，然后照着复刻一份。常见结果是：

| 常见做法 | 后果 |
|---|---|
| 一次扫描 → 一份报告 | 结论没有证据链，事后无法复核 |
| "看起来是这样"直接开写 | 把猜测写成了事实；出问题找不到源头 |
| 让模型"注意安全" | 提示词不是边界，换个说法就绕过去了 |
| 两个工具各干一半 | 分析结论和重建实现之间没有交接物 |

`dsh-forge` 的做法是**把纪律做成代码**：

- 证据分四态（`OBSERVED / DERIVED / INFERRED / UNKNOWN`），**每态有强约束**——"猜的"写不进 `OBSERVED`；
- 任务有状态机（10 态），**跳步直接拒**，暂停后不许后台继续；
- 工具走**显式注册表**，未登记一律 `DENY`（含策略自身出错时）；
- 写操作**必须绑定审批摘要**，参数一改审批立即失效。

这些不是提示词，是会被测试卡住的代码。

## 三个特色

### 1. 证据纪律是可执行的，不是口号

```js
// INFERRED 必须给依据 + 替代解释 + 验证建议，否则写不进去
evidence({ status: 'INFERRED', claim: '它有后台上报' })
// ✗ INFERRED 必须说明 inference_basis
// ✗ INFERRED 必须列出 alternatives
// ✗ INFERRED 必须给出 verification

// UNKNOWN 必须说清缺什么——不允许推断成"安全"或"恶意"
evidence({ status: 'UNKNOWN', missing: '没有抓包' })   // ✓
```

报告侧同样硬性：每条 finding **必须挂真实存在的证据 id**，并且**不提供风险总分**——因为"一个缺乏依据的总分"会掩盖真实风险。

### 2. 默认拒绝 + 审批绑定 + 失败关闭

```
未登记动作           → DENY (ACTION_NOT_REGISTERED)
策略内部异常         → DENY (POLICY_ERROR)      ← 失败关闭，不降级为允许
声明网络但无 NETWORK → DENY (NETWORK_NOT_DECLARED)
写操作无审批         → REQUIRE_APPROVAL         ← 不是"允许"
审批后改参数重放     → REQUIRE_APPROVAL (APPROVAL_PARAMS_CHANGED)
审批无过期时间       → 无效
```

审批摘要是 `sha256(action + 参数)`：**参数一改，摘要就变，旧审批作废**。

### 3. 一份契约，跨两个产品

`Project / Task / Run / Evidence / Artifact / Report` 六类实体带显式 `schema_version`，
主版本不符即拒。所以"分析侧的证据"和"复刻侧的规格"能用同一套 ID、同一种状态语义交接——
这正是两个工具合并成合集后最容易烂掉的地方。

## 30 秒上手

```bash
git clone https://github.com/FGCGDroid/dsh-forge.git
cd dsh-forge/dsh-forge

node examples/run-demo.mjs     # 不装 DSH 也能跑：枚举 → 证据校验 → 状态机 → 策略 → 报告
npm run check                  # 结构 + 技能目录预检 + 环境 + 90 项测试
```

装进 DSH：

```bash
node scripts/fetch-vendors.mjs      # 从 GitHub 拉两个产品（不读本机任何插件目录）
pnpm add link:<本目录绝对路径>
```

重启 DSH → 新建会话 → 选 **深锻·合集**。

## 能力矩阵

| 层 | 有 | 没有（明确不宣称） |
|---|---|---|
| 契约 | 六类实体 + 8 份 JSON Schema + 版本兼容判定 | — |
| 状态机 | 10 态、严格迁移表、终态不可迁、恢复规则 | 自动编排（无工作流） |
| 安全 | 默认拒绝、审批绑定、路径边界、配额、超时、不可信内容、日志脱敏、审计 | **沙箱**（靠 OS/容器） |
| 报告 | JSON / Markdown、十一项内容、证据引用校验 | HTML / SARIF |
| 适配器 | 清单校验、生命周期状态机、五个能力声明 | 执行层（全部 `not-implemented`） |
| CLI | `doctor / schema / policy check / adapter list` | `rea`/`craft` 子命令（属产品，明确失败） |

## 一条命令看懂设计

```bash
node examples/run-demo.mjs
```

输出会依次演示：非法证据被拒 → 状态机跳步被拒 → 未登记动作 DENY → 审批改参数失效 → 报告渲染。
全部是纯本地运算：**不联网、不执行外部工具、不写文件**。

## 结构

```
dsh-forge/        # 仓库根
└── dsh-forge/    # 插件包
    ├── src/core/          六类实体 + 状态机
    ├── src/security/      策略 · 审批 · 审计 · 路径 · 配额 · 不可信内容
    ├── src/adapters/      清单与生命周期 + jadx/ghidra/adb/frida/playwright 声明
    ├── src/logging/       §12.1 字段 + 脱敏
    ├── src/errors.js      §12.2 七类错误
    ├── src/reports/       报告渲染
    ├── src/cli/           CLI
    ├── schemas/           8 份 JSON Schema
    ├── tests/             unit · integration · security(SEC-001~010)
    ├── docs/              9 份交付物
    └── cordis.patch.yml   预设「深锻·合集」
```

## 安全边界：写清楚它挡不住什么

1. **不是沙箱**。没有容器、没有低权限账户、没有 cgroup。策略是决策层，隔离要靠宿主/OS。
2. **不拦模型**。模型若用宿主的 fs/shell 工具直接写文件，本插件不在链路上。
3. **不解析二进制**。解析器内存安全不在本仓库范围。
4. **适配器全未实现**。登记 ≠ 可用；`forge doctor` 会断言"没有任何适配器被标成已实现"。
5. **无持久化**。任务状态随进程消失；工程数据由产品包落盘。

`docs/SECURITY_POLICY.md` 与 `docs/THREAT_MODEL.md` 逐条写了"谁负责挡"。

## 文档

| 文件 | 内容 |
|---|---|
| [docs/BASELINE_AUDIT.md](dsh-forge/docs/BASELINE_AUDIT.md) | 功能/依赖/权限/测试基线 + 未验证项 |
| [docs/THREAT_MODEL.md](dsh-forge/docs/THREAT_MODEL.md) | 资产、攻击面、缓解、责任划分 |
| [docs/ARCHITECTURE.md](dsh-forge/docs/ARCHITECTURE.md) | 组件、依赖方向、数据流 |
| [docs/SECURITY_POLICY.md](dsh-forge/docs/SECURITY_POLICY.md) | 实际执行的策略与"做不到的事" |
| [docs/ADAPTER_SDK.md](dsh-forge/docs/ADAPTER_SDK.md) | 清单字段、生命周期、接入步骤 |
| [docs/TEST_PLAN.md](dsh-forge/docs/TEST_PLAN.md) | 测试分层与 SEC 用例对照 |
| [docs/RELEASE_CHECKLIST.md](dsh-forge/docs/RELEASE_CHECKLIST.md) | 发布门禁、平台矩阵、回滚 |
| [docs/USER_GUIDE.md](dsh-forge/docs/USER_GUIDE.md) | 安装、首次使用、FAQ |
| [docs/CONTRIBUTING.md](dsh-forge/docs/CONTRIBUTING.md) | 开发环境、PR 流程、代码约定 |

## 平台与兼容

| 项 | 状态 |
|---|---|
| Windows 11 x64 | ✅ 已实测（90 项测试） |
| Ubuntu LTS x64 | 未验证（不标"支持"） |
| macOS ARM64 | 未验证 |
| DSH | 0.2.2-rc.5（来自 bundle manifest；Cordis 版本未确认） |
| Node | ≥ 20（本机 24.19.0） |
| 运行依赖 | **0 个** |

## 与两个产品的关系

```
            会话（深锻·合集）
                    │
        ┌───────────┴───────────┐
  dsh-rea-workbench      dsh-craft-anything-mode
  （取证 / 证据链）        （Study→Spec→Build→Check）
        └───────────┬───────────┘
              Shared Core（本仓库）
```

本仓库**不复制**两个产品的代码，也不改写它们的 patch。它们各自独立安装：

- <https://github.com/FGCGDroid/rea-workbench>
- <https://github.com/FGCGDroid/dsh-craft-anything-mode>

## 许可

MIT © FGCGDroid。第三方说明见 [dsh-forge/LICENSE](dsh-forge/LICENSE)。
