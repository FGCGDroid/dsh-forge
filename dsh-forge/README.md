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
| `dsh-forge/rea` | 本地文件初筛、结构元数据及版本比较 |
| `dsh-forge/craft-prepare`、`dsh-forge/build-contract` | 规格检查和证据交接 |
| `dsh-forge/dsh-rea` | 经授权调用宿主已注册的 REA 工具 |
| `dsh-forge/container-build` | 使用本地固定镜像执行隔离构建检查 |

模块调用示例和限制见 [持久化与调度](docs/DURABLE_CORE.md)、[引擎迁移记录](docs/ENGINE_MIGRATION.md) 和 [隔离构建](docs/CONTAINER_BUILD.md)。

## 安全与兼容性

宿主负责提供可信的权限配置、输入筛选、审批与结果验证。应用层路径检查无法限制任意宿主进程。容器接口需要可信的本地 Docker 服务和预先加载的固定镜像，默认不会下载镜像。实际容器隔离验收需在具备该环境的机器上运行。

当前本地静态分析不执行样本。复杂反编译、动态分析和协议分析依赖外部提供器。现有预设工具不会自动开启自主执行。功能覆盖和未完成项见 [架构验收记录](docs/FORGE_2_ACCEPTANCE.md)。

## 安装与贡献

将本目录作为 DSH 插件链接后重启 DSH，选择深锻合集预设。开发与安全说明见 [贡献指南](docs/CONTRIBUTING.md) 和 [威胁模型](docs/THREAT_MODEL.md)。许可证为 MIT，第三方许可见源码内许可文件。
