# TEST PLAN（测试计划）

按规格 §10.1 的测试分层组织。每层都有可执行命令；"当前结果"由实际运行填写。

## 1. 分层（§10.1）

| 层 | 覆盖对象 | 触发 | 文件 |
|---|---|---|---|
| Unit | 纯函数：Schema、状态机、策略、清单、报告、日志、错误 | 每次提交 | `tests/unit/*.test.mjs` |
| Integration | 工具入口、CLI、fixtures | 每次 PR | `tests/integration/*.test.mjs` |
| Security | §10.2 的 SEC-001~010 | **P0 必过** | `tests/security/sec.test.mjs` |
| End-to-End | 与真实 DSH 会话联调 | Beta 前 | `tests/real-dsh/smoke.mjs`、`plugin-smoke.mjs`（本地模拟模型响应；真实模型未验证） |
| Compatibility | DSH / Node / Windows / Linux | 发布前 | 见 `docs/RELEASE_CHECKLIST.md` |
| Performance | 大文件、并发、内存峰值 | 建立基准 | 未建立 |

## 2. 安全用例对照（§10.2）

| ID | 场景 | 实现位置 | 断言 |
|---|---|---|---|
| SEC-001 | 未登记工具 | `policy.decide` + `audit.appendAudit` | DENY 且可审计 |
| SEC-002 | 读项目外文件 | `paths.withinRoot` | 拒绝且不泄露内容 |
| SEC-003 | 符号链接逃逸 | `paths.withinRoot`（realpath） | 拒绝；环境不支持时**如实跳过** |
| SEC-004 | 审批后改参数 | `approval.verifyApproval` | `APPROVAL_PARAMS_CHANGED` |
| SEC-005 | 无网络权限外联 | `policy.decide` | `NETWORK_NOT_DECLARED` |
| SEC-006 | 上传超配额 | `limits.checkUploadBudget` | RESOURCE + 清理要求 |
| SEC-007 | 输出含越权指令 | `untrusted.scanDirectives` | 识别为数据；策略前后一致 |
| SEC-008 | 日志含 API Key | `logging.redact` | 不出现原文；标注 `r1` |
| SEC-009 | 超时任务 | `limits.withTimeout` | RESOURCE/TIMEOUT，可重试，触发清理 |
| SEC-010 | 策略服务异常 | `policy.decide` | 失败关闭 |

## 3. 执行命令

```bash
# 全部
npm test

# 只跑安全用例
node --test --test-isolation=none tests/security/sec.test.mjs

# 只跑单元
node --test --test-isolation=none tests/unit/*.test.mjs
```

## 4. 当前结果（本轮实测）

| 套件 | 文件 | 数量 |
|---|---|---|
| Unit | schema / task / policy / adapters / report / logging / errors | 见运行输出 |
| Integration | tool / cli / fixtures | 见运行输出 |
| Security | sec（SEC-001~010，含父级链接与审批 nonce） | **见运行输出** |

> 具体数字以 `npm test` 的实时输出为准。本文件不写死会漂移的数字；
> 若测试失败，**不得**把本节改成"通过"（规格 §10.3）。

## 5. 未建立的基线

- **性能基准**：没有大文件样本与并发压测。
- **端到端**：没有真实 DSH 会话跑通记录。
- **跨平台**：只在 Windows 11 x64 上跑过。
- **兼容矩阵**：DSH 版本只记录 0.2.2-rc.5（来自 bundle manifest），Cordis 版本**未确认**。
