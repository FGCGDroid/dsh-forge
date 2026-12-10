# CONTRIBUTING（贡献指南）

## 1. 开发环境

- Node.js **>= 22.8**（测试用 `--test-isolation=none`，该参数 22.8 起提供）
- 无需安装依赖（本包运行依赖为 0）
- Windows 11 / Ubuntu LTS 为主要验证平台

## 2. 提交前必做

```bash
npm run validate:patch   # 预设结构
npm test                 # 全部测试（含 SEC-001~010）
node src/cli/index.mjs doctor
```

四项都要绿。**不允许**把失败的测试改成"通过"，也不允许删断言绕过。

## 3. PR 流程（规格 §11.1）

```
PR opened
  → 结构检查（validate:patch）
  → 单元测试（tests/unit）
  → 安全用例（tests/security，P0 必过）
  → 集成测试（tests/integration）
  → 文档与已知限制更新
  → 评审后合并
```

CI 配置文件：`.github/workflows/ci.yml`。

## 4. 代码约定

- **零运行依赖**：新增依赖需要单独说明理由（安全、体积、维护成本）。
- 纯函数优先：Schema / 状态机 / 策略不读盘、不发网络、不起进程。
- 错误用 `src/errors.js` 的七类，不要裸抛 `Error`。
- 日志用 `src/logging/logger.js`，不要 `console.log`（会绕过脱敏）。
- 新增字段先改 `schemas/*.schema.json`，再改代码与测试。
- 注释写"为什么"，不写"是什么"。

## 5. 安全相关改动

- 涉及策略、审批、路径、配额、脱敏的改动，**必须**同时加或改 `tests/security/sec.test.mjs` 的用例。
- 不得让策略在异常时放行（失败关闭是硬约束）。
- 不得在日志、错误、报告中出现密钥原文。

## 6. 文档要求

改动影响以下任一文档时必须同步：

| 改动 | 需要更新 |
|---|---|
| 枚举 / Schema | `schemas/*.json` + `docs/ARCHITECTURE.md` |
| 策略规则 | `docs/SECURITY_POLICY.md` + 安全用例 |
| 预设结构 | `npm run validate:patch` 的检查项 |
| 适配器 | `src/adapters/<id>/README.md` + `docs/ADAPTER_SDK.md` |
| 已知限制 | `docs/RELEASE_CHECKLIST.md` §5 |

## 7. 报告问题

请附：`forge doctor` 输出、复现命令、期望与实际、是否涉及安全边界。
安全问题不要在公开 issue 贴密钥或样本。

## 8. 许可

贡献即同意以 MIT 许可发布（© FGCGDroid）。
