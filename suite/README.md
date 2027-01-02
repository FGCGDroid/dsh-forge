# 深锻合集

本仓库包含独立 REA、Craft 和 Forge 工作流插件。

| 目录 | 用途 |
| --- | --- |
| [rea逆向](rea逆向/README.md) | 独立逆向分析工作台 |
| [复刻模式](复刻模式/README.md) | 独立净室复刻工具 |
| [dsh-forge](dsh-forge/README.md) | Forge 2.0 工作流、内置 REA/Craft、证据与 DSH 子智能体编排 |

Forge 的主预设为 `forge`，只读预设为 `forge-readonly`。内置工具使用 `forge_*` 命名，独立产品仍可分别安装。Forge 的策略层需要宿主权限与操作系统隔离配合。

## 开发环境

需要 Node.js 22.13 或更新版本。DSH 兼容范围见 [Forge 清单](dsh-forge/package.json)。

```sh
npm install --ignore-scripts --legacy-peer-deps
npm run check:packaging
npm run check:presets
npm run check:links
npm test
```

完整合集检查使用 `npm run check`。仅测试 Forge 可运行 `npm run test:forge`。

DSH 组件冒烟需要单独安装锁定依赖。

```sh
npm ci --ignore-scripts --prefix dsh-forge/tests/real-dsh
npm run test:real-dsh
```

真实容器测试见 [Forge 验收文档](dsh-forge/docs/FORGE_2_ACCEPTANCE.md)，需要对应环境和依赖。

## 运行边界

本地自动测试和 DSH 组件冒烟不能证明桌面模型、实际角色预设或外部 REA 服务已通过验收。严格角色隔离需要可信宿主核验预设权限。共享锁、预算和强制目录锚定需要宿主显式配置。详情见 [角色权限](dsh-forge/docs/DSH_ROLE_PERMISSIONS.md)、[工作区锁](dsh-forge/docs/PROCESS_LOCKS.md)和[预算](dsh-forge/docs/EXECUTION_BUDGET.md)。
