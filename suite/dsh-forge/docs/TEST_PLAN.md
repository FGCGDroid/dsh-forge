# TEST PLAN（测试计划）

按规格 §10.1 的测试分层组织。每层都有可执行命令；"当前结果"由实际运行填写。

## 1. 分层（§10.1）

| 层 | 覆盖对象 | 触发 | 文件 |
|---|---|---|---|
| Unit | 纯函数：Schema、状态机、策略、清单、报告、日志、错误 | 每次提交 | `tests/unit/*.test.mjs` |
| Integration | 工具入口、CLI、fixtures、ForgeService、Runtime Artifact Contract/资源锁、REA 桥 | 每次 PR | `tests/integration/*.test.mjs` |
| Craft | 内置 Craft 引擎、G1–G5、11 阶段流水线、路径与构造边界 | 每次 PR | `tests/craft/*.test.mjs` |
| Security | §10.2 的 SEC-001~010 | **P0 必过** | `tests/security/sec.test.mjs` |
| End-to-End | 与真实 DSH 会话联调 | Beta 前 | `tests/real-dsh/smoke.mjs`、`plugin-smoke.mjs`（本地模拟模型响应；真实模型未验证） |
| Compatibility | DSH / Node / Windows / Linux | 发布前 | 见 `docs/RELEASE_CHECKLIST.md` |
| Performance | 大文件、并发、内存峰值 | 建立基准 | 未建立性能基准；`tests/unit/resources.test.mjs` 只验证调度/锁行为 |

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

## 4. 当前结果（v1.6.1 本轮实测）

| 套件 | 文件 | 数量 |
|---|---|---|
| 全量 `npm test` | tests/unit、tests/integration、tests/craft、tests/security | **431/431 通过** |
| 新增专项 | knowledge / dashboard / adapter-schema / resources / ReaEngine / runtime-contract / policy L0–L5 / plugin-manifest / workbench auto provider | 已包含在全量中 |
| Security | sec（SEC-001~010，含父级链接与审批 nonce） | 随全量通过 |
| Real DSH | `tests/real-dsh/smoke.mjs`、`plugin-smoke.mjs` | 使用固定真实 DSH Agent + 本地模拟模型响应；v1.6.1 已通过自动 REA 提供器路由验证，发布前复跑 |
| CI | Windows/Ubuntu Node 22/24 + 真实容器隔离 | 由 GitHub Actions 发布前复跑 |

> 数字以发布前最后一次 `npm test` 实时输出为准；若测试失败，**不得**把本节改成“通过”（规格 §10.3）。

## 5. 未建立的基线

- **性能基准**：没有大文件样本、长时并发与内存峰值基准。
- **真实模型/外部服务端到端**：真实 DSH 宿主与模拟模型响应的冒烟通过；真实模型、真实 Ghidra/JADX/Frida/REA 服务和目标机器 Docker 未验收。
- **跨进程锁**：`ResourceScheduler`/`WorkspaceWriteLocks` 是进程内机制，没有跨进程压力结论。
- **兼容矩阵**：以发布前真实 DSH 冒烟与 GitHub Actions 平台结果为准；真实外部 REA 服务版本组合未验收。
