# 深锻 · dsh-forge

> 把「逆向分析」与「净室复刻」放进同一个会话的**合集层**：共享契约、统一证据纪律、默认拒绝的安全边界。

**适用对象**：需要在同一会话里先弄清一个软件怎么工作、再照着重建一份实现的人——安全研究、兼容性重建、协议复刻。**不适用**：只想跑一次扫描、只要一个报告的场景（用单个产品更快）。

支持格式与外部依赖见下方「能力与边界」；外部工具（jadx/ghidra/adb/frida/playwright）**全部未实现**，只声明了接口。

<!-- 演示 GIF 待补：本插件尚未安装进真实会话，没有真实运行画面。规格 §14.1 要求"演示来自真实运行版本"，所以这里先留空，不放伪造截图。 -->

## Quick Start（一分钟）

```bash
cd dsh-forge
npm run fetch-vendors      # 从 GitHub 拉两个产品（不读任何本机插件目录）
npm run validate:patch     # 校验预设结构
npm test                   # 全部测试（含 SEC-001~010）
node examples/run-demo.mjs # 不装 DSH 也能跑一遍契约
pnpm add link:<本目录绝对路径>
```

装完**重启 DSH**，新建会话选 **深锻·合集**。

## 能力与边界

| 层 | 有什么 | 没有什么 |
|---|---|---|
| 本插件（合集层） | 六类实体 Schema、任务状态机（10 状态）、默认拒绝策略 + 审批绑定、适配器声明与生命周期、报告渲染（JSON/Markdown）、日志脱敏、错误七类、路径/配额/超时/不可信内容 | 沙箱、持久化、适配器执行、HTML/SARIF 报告 |
| `dsh-rea-workbench` | 逆向分析产品（独立仓库） | — |
| `dsh-craft-anything-mode` | 净室复刻产品（独立仓库） | — |

**平台**：Windows 11 x64 已实测；Ubuntu/macOS **未验证**，不标"支持"。
**依赖**：运行依赖 0 个；两个产品是可选的 `peerDependencies`。

## 一次真实运行长什么样

```
> 用 forge action=schema 告诉我证据状态
OBSERVED / DERIVED / INFERRED / UNKNOWN

> 校验这条证据：{"status":"INFERRED","claim":"它有后台上报"}
拒绝：INFERRED 必须说明 inference_basis、列出 alternatives、给出 verification
```

证据纪律是硬约束，不是提示词建议——所以"猜的"会被拦下。

## 安全模型、数据流、权限、隐私

- **默认拒绝**：动作未登记即 `DENY`；策略异常也 `DENY`（失败关闭）。
- **审批绑定**：`sha256(action + 参数)`；参数一变审批失效；无过期时间的审批无效。
- **路径边界**：真实路径（解析符号链接）判定，不做字符串前缀比较。
- **数据流**：`用户请求 → 策略判定 → 状态机/契约 → 报告`；**没有任何路径启动子进程或发起网络请求**。
- **权限**：不读凭据；日志与错误双脱敏并标注规则版本 `r1`。
- **隐私**：默认本地处理；无遥测。
- **诚实的边界**：这不是沙箱。模型若用宿主的 fs/shell 工具，本插件不在链路上。

详见 `docs/SECURITY_POLICY.md` 与 `docs/THREAT_MODEL.md`。

## 路线图 / 已知限制 / 贡献 / 支持

**路线图**（按规格 §15 工作包）

| 工作包 | 状态 |
|---|---|
| WP0 基线审计 | ✅ `docs/BASELINE_AUDIT.md` |
| WP1 安全基线 | ✅ 策略/审批/路径/配额/日志 + SEC-001~010 |
| WP2 Shared Core | ✅ Schema + 状态机 + 契约测试 |
| WP3 REA MVP | ⬜ 属 `dsh-rea-workbench` |
| WP4 CRAFT MVP | ⬜ 属 `dsh-craft-anything-mode` |
| WP5 Adapter SDK | 🟡 清单与生命周期有；执行层无 |
| WP6 Release | ⬜ 未在干净环境安装，未出包 |

**已知限制**：不是沙箱 · 适配器全未实现 · 无持久化 · 只支持 JSON/Markdown · 未与真实会话联调（详见 `docs/RELEASE_CHECKLIST.md` §5）。

**贡献**：见 `docs/CONTRIBUTING.md`。改安全相关代码必须同时改 `tests/security/sec.test.mjs`。

**支持**：先跑 `node src/cli/index.mjs doctor`，把输出附在 issue 里。安全问题不要贴密钥或样本。

## 文档索引（规格 §17 交付物）

| 文件 | 内容 |
|---|---|
| `docs/BASELINE_AUDIT.md` | 功能/依赖/权限/测试基线 + 未验证项 |
| `docs/THREAT_MODEL.md` | 资产、攻击面、缓解、责任划分 |
| `docs/ARCHITECTURE.md` | 组件、依赖方向、数据流、部署 |
| `schemas/*.json` | 7 类实体的 JSON Schema |
| `docs/SECURITY_POLICY.md` | 实际执行的策略与"做不到的事" |
| `docs/ADAPTER_SDK.md` | 清单字段、生命周期、接入步骤 |
| `docs/TEST_PLAN.md` | 测试分层与 SEC 对照 |
| `docs/RELEASE_CHECKLIST.md` | 发布门禁、平台矩阵、回滚 |
| `docs/USER_GUIDE.md` | 安装、首次使用、FAQ |
| `docs/CONTRIBUTING.md` | 开发环境、PR 流程、代码约定 |

## 许可

MIT © FGCGDroid。第三方说明见 `LICENSE` 末段。
