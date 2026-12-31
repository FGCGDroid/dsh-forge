# 深锻 · Forge

Forge 提供软件研究与独立重建的共享核心、证据账本和 DSH 调度接口。现有 `forge` 预设工具继续提供契约、策略和报告操作。持久化及自主调度通过下列模块接口接入。

## 快速检查

需要 Node.js 22.13 或更新版本。

```bash
npm ci --ignore-scripts --legacy-peer-deps
npm run check
npm ci --ignore-scripts --prefix tests/real-dsh
node tests/real-dsh/smoke.mjs
```

DSH 测试使用固定版本的真实 Agent 和本地模拟模型响应，无需凭据。完整外部模型会话需要单独配置。

## 已实现的模块

| 导出 | 用途 |
|---|---|
| `dsh-forge/durable-store` | SQLite 任务、租约、产物、事件和检查点 |
| `dsh-forge/evidence-ledger` | 证据记录、检索、关系遍历和独立验证引用 |
| `dsh-forge/planner`、`dsh-forge/plan-validator`、`dsh-forge/dsh-workflow` | REA、Craft、Hybrid 计划、统一 DAG 校验（持久化前强制）及受控 DSH 调度 |
| `dsh-forge/forge-service` | 插件级 `ForgeService` 单例：统一装配 Planner / PlanValidator / DurableStore / Runtime / AdapterRegistry，供 DSH 编排工具共享 |
| `dsh-forge/rea` | 本地文件初筛、结构元数据及版本比较 |
| `dsh-forge/craft-prepare`、`dsh-forge/build-contract` | 规格检查和证据交接 |
| `dsh-forge/dsh-rea` | 经授权调用宿主已注册的 REA 工具 |
| `dsh-forge/container-build` | 使用本地固定镜像执行隔离构建检查 |

模块调用示例和限制见 [持久化与调度](docs/DURABLE_CORE.md)、[引擎迁移记录](docs/ENGINE_MIGRATION.md) 和 [隔离构建](docs/CONTAINER_BUILD.md)。

DSH 工具入口（均由同一个 `ForgeService` 实例处理，旧 `forge` 工具保留兼容）：

- `forge_plan`：生成并校验计划，持久化计划、任务与工作流元数据（`workflowId = planId`）。
- `forge_run`：启动统一 Runtime，立即返回 `workflowId / planId / running`；任务由通过 `dshForge.registerAdapter()` 注册的 Adapter 执行，每个 `adapter.execute` 仍需审批。
- `forge_status`：按 `workflowId` 或 `planId` 查询持久化状态与任务状态。
- `forge_approve`：为工作流的 adapter 执行签发限时、绑定 scope 的审批；DSH 宿主在 `tools/pre-execute` 上要求用户确认后才会执行该工具。
- `forge_cancel`：向活动 Runtime 发出取消请求，返回 `cancel_requested` 且 `terminated:false`；实际停止状态以 `forge_status` 为准。
- `forge_report`：输出工作流编排报告（任务状态、计数与限制说明），不替代独立验证、证据台账校验或产物审计。

工作流默认持久化到 `$DSH_HOME/forge/forge.db`（可用 `DSH_FORGE_DB` 或插件配置 `dbPath` 覆盖）。插件加载只注册服务与工具，不打开数据库、不自动执行任务；卸载时停止领取新任务、请求取消活动执行并等待其落盘后关闭连接。

## 安全与兼容性

宿主负责提供可信的权限配置、输入筛选、审批与结果验证。应用层路径检查无法限制任意宿主进程。容器接口需要可信的本地 Docker 服务和预先加载的固定镜像，默认不会下载镜像。实际容器隔离验收需在具备该环境的机器上运行。

当前本地静态分析不执行样本。复杂反编译、动态分析和协议分析依赖外部提供器。现有预设工具不会自动开启自主执行。功能覆盖和未完成项见 [架构验收记录](docs/FORGE_2_ACCEPTANCE.md)。

## 安装与贡献

将本目录作为 DSH 插件链接后重启 DSH，选择深锻合集预设。开发与安全说明见 [贡献指南](docs/CONTRIBUTING.md) 和 [威胁模型](docs/THREAT_MODEL.md)。许可证为 MIT，第三方许可见源码内许可文件。
