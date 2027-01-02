---
name: rea-call-graph
description: 【结构】调用图与路径追踪：从入口走到关键函数，识别分发器、间接调用与不可达分支
whenToUse: 需要理解整体控制流、找关键路径、或判断某函数是否真的会被调用时
category: 调用图
tags: [rea, callgraph, xrefs, trace]
enabled: true
---

# 调用图与路径

## 1. 先定根

- 入口：`mcp__rea__binary_overview` 的 entry，或 `procedures query=entry`。
- 导出：`list_names` 过滤导出符号。
- 关注点：从可疑字符串/导入反推到的函数。

## 2. 展开

```
rea_workbench action=call_graph address=<根> direction=forward
```

- `direction=backward` 找“谁调用它”，适合判断入口与可达性。
- 结果按层级（L0/L1/…）展示，每个节点带直接调用数；点击节点查看函数详情。
- 原生 `get_call_graph` 返回同样的图，节点带 `ok/error` 状态；失败节点是显式错误，不是“没有调用”。

## 3. 路径追踪

```
mcp__rea__trace_call_path { "start": "<起点>", "goal": "<终点>", "direction": "forward" }
```

- 返回访问过的节点、直接边、最短路径与未知项。
- 找不到目标时：区分“确实不可达”和“间接调用没解析”。后者必须写进限制。

## 4. 间接调用

- 虚表/函数指针/PLT 会以未解析形式出现：看 `resolve_native_call_targets { "address": "<调用指令地址>" }`。
- Go/Rust/ObjC/Swift 的调度常走运行时；结合 `inspect_native_api`、`inspect_native_dispatch_metadata`。
- 分发器（switch/跳转表）先看基本块数量与 `inspect_native_api` 的 case 映射，再决定是否逐个展开。

## 5. 结论怎么下

- “A 调用 B”只能是工具给出的直接边；推理出的边必须标 `inferred`。
- 调用图是**已解析的直接调用**，不是完整程序 CFG：把覆盖率限制写清楚。
- 递归/环：记录环上的函数集合，不要试图用层级深度硬展开。

## 输出

- 一张关键路径：`入口 → … → 目标函数`，每跳带地址。
- 一份未知清单：未解析的间接调用、失败节点、未分析的 external。
