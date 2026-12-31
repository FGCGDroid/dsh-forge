# RELEASE CHECKLIST（发布门禁）

对应规格 §10.3 发布质量门禁与 §11.2 Release 流程。**未验证的项目不得标为已支持。**

## 1. 门禁（§10.3）

| # | 门禁 | 状态 | 依据 |
|---|---|---|---|
| 1 | 无未处理的 P0 安全缺陷 | 🟡 部分 | SEC-001~010 全过；**没有第三方审计** |
| 2 | 所有声明支持的安装路径至少一次干净环境验证 | ⬜ 未完整 | Windows 本机链接安装与 DSH 宿主验证通过；干净环境/多平台安装未全量验证 |
| 3 | 核心端到端测试通过 | ✅ 宿主级通过 | 当前桌面 DSH 0.4.1-alpha.1 热重载 v1.6.1；真实 `SubagentRuntime`/插件 ToolsService 冒烟通过；自动 REA 提供器六域健康且 `runtime-analysis` 已实际路由 MCP；真实模型与真实目标分析结果未端到端验证 |
| 4 | 依赖审计、许可证检查、Secret Scan | 🟡 部分 | 零运行依赖；CI 已运行 `scripts/secret-scan.mjs`；无第三方审计 |
| 5 | 发布包可校验来源、版本与哈希 | ✅（无签名） | v1.6.1 生成 tgz、SHA-256 与 GitHub Release 资产摘要；**未做代码签名** |
| 6 | CHANGELOG、升级说明、回滚说明、已知限制齐全 | 🟡 部分 | `docs/RELEASE_NOTES.md`（v1.6.1/v1.6.0）+ README/本文件升级、回滚与限制说明；**无独立 CHANGELOG** |
| 7 | 截图与演示来自真实运行 | ✅ | `docs/demo` 来自真实 stdout；无伪造截图 |

## 2. 发布步骤（§11.2）

1. 冻结候选版本，生成变更清单。
2. 干净环境构建并跑测试。
3. 生成 SBOM（直接与传递依赖）——当前直接依赖为 0，需生成空 SBOM 并说明。
4. 对制品算哈希并保留构建日志。
5. 检查许可证、第三方声明、安全公告。
6. 发布 Release Notes、兼容矩阵、升级指南。
7. 安全修复须给受影响版本与缓解措施。

## 3. 平台支持矩阵（§13.3）

| 平台 | 核心 CLI | 静态分析 | 动态分析 | 浏览器测试 | 状态 |
|---|---|---|---|---|---|
| Windows 11 x64 | ✅ 已验证 | 部分（本地初筛/元数据；外部适配器未内置） | 未内置（依赖宿主 Adapter） | 未内置 | **目标平台**，已做 DSH 宿主冒烟 |
| Ubuntu LTS x64 | ⬜ 人机未验证（CI 通过） | 部分（本地初筛/元数据） | 未内置（依赖宿主 Adapter） | 未内置 | 目标平台 |
| macOS ARM64 | 未验证 | 部分（本地初筛/元数据） | 未内置（依赖宿主 Adapter） | 未内置 | 候选 |
| Android Termux | 未验证 | 部分（本地初筛/元数据） | 未内置（依赖宿主 Adapter） | 不适用 | 实验性 |

> 未验证的平台**不得**写成"支持"。

## 4. 回滚

- 本插件只有一个 bundle 与一行 patch：删除 profile 依赖并重启即可回滚。
- 工作流数据保留在 `$DSH_HOME/forge/forge.db`（v1.6.1 沿用 schema v7，含 approvals/knowledge/artifact_files）；回滚应用代码前先备份数据库。旧版代码遇到更高 schema 会拒绝打开，回滚需恢复兼容数据库快照或保留新库；外置产物在 `workspaceRoot/artifacts` 或 `<db 目录>/forge-data/artifacts`，回滚不会自动删除。
- 回滚不会删除产品包管理的审计文件（`audit/*.jsonl`）。

## 5. 已知限制

- 不是沙箱；模型绕开工具即可写文件。
- 不内置 Ghidra/JADX/Frida/Playwright 等外部应用适配器；默认由 DSH 原生托管子智能体执行，外部 Adapter 由宿主按 `role` 注册。
- 旧 `forge` 契约工具使用进程内状态；编排工作流使用 SQLite（`$DSH_HOME/forge/forge.db`）持久化。
- 报告只支持 JSON / Markdown。
- 资源额度与项目写锁是进程内机制，不是跨进程锁或 OS 沙箱。
- REA 的 Function Analysis/Xrefs(Callers/Callees)/Call Graph/Deep Coverage/Feature Trace/Runtime Analysis 必须由宿主注册健康提供器；未注册时明确失败。
- JSON Schema 执行面是受支持子集；向量检索需宿主 embedding Provider；UI 是离线只读 HTML 仪表盘。
- DSH 原生子智能体的工具来自当前 DSH 预设，尚未强制 worker 工具白名单；取消可能落为 `PAUSED`，完整失败传播/重试属 P1 后续。
- 真实模型、外部 REA 分析服务、目标机器 Docker、跨进程锁、干净环境安装矩阵与第三方安全审计仍需单独验收。
- v1.6.1 起 `engines.dsh` 固定为 `^0.4.1-alpha.1`；升级到 DSH 0.5+ 前需重新验收并更新范围。
