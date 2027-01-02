---
name: rea-version-compare
description: 【对比】对比两个版本/构建：清单、函数、应用图与行为差异，区分“静态差异”与“因果关系”
whenToUse: 需要回答升级改了什么、补丁影响哪些函数、两个构建是否等价时
category: 对比
tags: [rea, compare, version, diff]
enabled: true
---

# 版本对比

目标：把“两个版本差在哪”说清楚，并明确哪些是差异、哪些只是候选、哪些无法判定。

## 1. 先固定身份

- 两个目标的路径、SHA-256、格式、架构、提供器。
- 用 `rea_workbench action=overview` 记录；容器目标用容器清单。
- 确认比较的是同一层：可执行文件、应用包、还是运行时捕获。

## 2. 选对比工具

| 对象 | 工具 |
| --- | --- |
| 两个容器/包 | `inspect_artifact` + `compare_artifacts`（按 occurrence 路径/内容/元数据） |
| 两个函数 | `compare_functions`（显式函数 Evidence，不做模糊匹配） |
| 两个 JS/Electron 应用 | `compare_application_versions` |
| 托管程序集 | `compare_managed_members` |
| WASM | `compare_wasm_interfaces` |
| 网页/截图/抓包 | `compare_web_captures` / `compare_web_screenshots` / `compare_process_captures` |
| 证据包 | `compare_bundles` |
| 差异汇总 | `find_changed_behavior`（静态差异保持候选，不是因果） |

## 3. 报告差异

- 按“新增 / 删除 / 修改 / 语义不清”分类；给出旧/新地址、函数名、证据 ID。
- 对每个改动写影响面：调用者、数据、配置、外部接口。
- 明确“未比较”的部分：未加载的模块、未分析的函数、被截断的页。

## 4. 验证因果

- 静态差异 ≠ 行为变化。需要行为结论时，用运行时捕获或受控进程实验验证。
- `correlate_static_and_runtime` 只建立假设，不证明因果。

## 5. 输出

```
# 版本对比：<A> → <B>
## 结论
## 身份（SHA-256 / 格式 / 提供器）
## 差异清单（新增/删除/修改）
## 影响面
## 证据（证据 ID）
## 未比较与限制
```

## 6. 边界

- 不用文件名、版本号或模糊相似度当等价证明。
- 不把“未发现差异”写成“没有差异”；要写清搜索边界。
