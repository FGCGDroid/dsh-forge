# BASELINE AUDIT（基线审计）

- 对象：`dsh-forge` 合集插件（本文档随代码一起交付，不是对外部产品的审计）
- 版本：1.0.0
- 审计方式：读源码 + 跑测试；**未联网**、未执行任何外部适配器

## 1. 功能基线

| 能力 | 状态 | 证据位置 |
|---|---|---|
| 六类实体 Schema 校验 | ✅ 实现 | `src/core/schema.js`，`tests/unit/schema.test.mjs` |
| 任务状态机（10 状态） | ✅ 实现 | `src/core/task.js`，`tests/unit/task.test.mjs` |
| 默认拒绝策略 + 审批绑定 | ✅ 实现 | `src/security/policy.js`，`tests/unit/policy.test.mjs` |
| 适配器清单与生命周期 | ✅ 实现 | `src/adapters/registry.js`，`tests/unit/adapters.test.mjs` |
| 报告渲染（JSON/Markdown） | ✅ 实现 | `src/reports/report.js`，`tests/unit/report.test.mjs` |
| 日志字段与脱敏 | ✅ 实现 | `src/logging/logger.js`，`tests/unit/logging.test.mjs` |
| 错误分类（七类） | ✅ 实现 | `src/errors.js`，`tests/unit/errors.test.mjs` |
| 路径边界 | ✅ 实现 | `src/security/paths.js` |
| 配额与超时 | ✅ 实现 | `src/security/limits.js` |
| 不可信内容处理 | ✅ 实现 | `src/security/untrusted.js` |
| CLI（doctor/schema/policy/adapter） | ✅ 实现 | `src/cli/index.mjs` |
| **外部适配器执行** | ❌ 未实现 | `src/adapters/<id>/README.md`（五个全部 not-implemented） |
| **沙箱 / 进程隔离** | ❌ 未实现 | 见 `docs/SECURITY_POLICY.md` §"做不到的事" |
| **持久化** | ❌ 未实现 | 任务状态在进程内；工程数据由产品包落盘 |

## 2. 依赖与许可证

| 项 | 结论 |
|---|---|
| 运行依赖 | **0 个**（`dependencies` 只有两个产品包的 `file:` 引用，属可选） |
| 开发依赖 | 0 个（测试用 `node:test`） |
| 许可证 | MIT © FGCGDroid；第三方说明见 `LICENSE` 末段 |
| 锁文件 | 无（本包不发布到 registry） |

## 3. 权限清单

| 权限 | 使用点 | 说明 |
|---|---|---|
| 文件读 | Schema 测试、fixtures、CLI 读 `schemas/` | 只读本包内文件 |
| 文件写 | 无（工具不落盘） | 审计写入由 `src/security/audit.js` 提供，需调用方给路径 |
| 子进程 | **无** | 不执行任何外部二进制 |
| 网络 | **无** | 不做任何出站请求 |
| 凭据 | **不读** | 日志与错误都做了脱敏 |

## 4. 测试基线

```
node --test tests/unit/*.mjs tests/security/*.mjs tests/integration/*.mjs
```

本轮实测：见 `docs/TEST_PLAN.md` 的"当前结果"。

## 5. 未验证项（如实列出）

- Windows 之外的平台：**未验证**。
- 与真实 DSH 会话的联调：**未验证**（插件未安装进 profile）。
- 两个产品包的实际安装组合：**未验证**（只验证了包名与版本来自 GitHub）。
- 适配器（jadx/ghidra/adb/frida/playwright）：**全部未实现**，无基线可言。

## 6. 迁移映射（从"无合集层"到本插件）

| 原状态 | 现在 | 影响 |
|---|---|---|
| 两个产品各自提供预设 | 增加 `forge` 预设（顺序 30） | 三个模式可并存，互不覆盖 |
| 证据只有产品自己的格式 | 增加 Shared Core 的六类实体 | 跨产品可用同一套 ID 与状态 |
| 策略分散在产品里 | 增加默认拒绝的策略层 | 本层只做决策；不代替产品内已有的门禁 |
