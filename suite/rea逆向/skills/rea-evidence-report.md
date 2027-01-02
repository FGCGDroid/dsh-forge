---
name: rea-evidence-report
description: 【交付】证据包、版本对比、未知项与 Markdown 报告：把分析变成别人能复核的交付物
whenToUse: 需要阶段性结论、版本差异、可审计报告，或要把结论交给他人复核时
category: 证据
tags: [rea, evidence, report, compare, unknowns]
enabled: true
---

# 证据与交付

## 1. 报告

```
rea_workbench action=report notes="<分析笔记>" include_functions=true include_strings=false
```

- 生成 Markdown：目标信息、概览、段表、函数/字符串清单（前 N 条）、备注、证据与限制。
- 工作台“报告”页可复制或下载 `.md`。
- 函数/字符串数量是清单计数，不代表“全部内容”；报告里保留这句限制。

## 2. 证据包

```
mcp__rea__export_evidence_bundle { "path": "C:\\analysis\\evidence.json", "overwrite": false }
mcp__rea__get_evidence_bundle  { "detail": "summary" }
```

- 证据包用于复核、对比与交接；导出是写文件（`write` 风险，需要创造模式与确认）。
- `get_evidence_bundle` 默认很大，先 `detail=summary` 看清单，再按 `filters` 精确取。

## 3. 版本对比

| 需求 | 工具 |
| --- | --- |
| 两个函数是否等价 | `compare_functions`（identity/pseudocode/assembly/calls/references/strings/cfg） |
| 两个容器哪些文件变了 | `compare_artifacts`（逻辑路径、内容哈希、图关系） |
| 两份证据包 | `compare_bundles`（记录成员、配对、未知项历史） |
| JS 应用两版 | `compare_application_versions` |
| 托管成员 | `compare_managed_members` |
| WASM 接口 | `compare_wasm_interfaces` |
| 截图 | `compare_web_screenshots` |
| 行为是否变了 | `find_changed_behavior`（聚合有效比较；缺证据时只给未决结论） |

对比结论要写：比较了哪些维度、缺失了哪些维度、哪些是 unknown，不能把“未返回差异”当成“完全一致”。

## 4. 未知项

- `list_unknowns` 看当前未决问题；`record_unknown` / `update_unknown` 记录与推进（写操作）。
- `verify_unknown_resolution` 校验某个未知项是否真的解决。
- 报告里保留“仍未解决”的清单，比假装闭环更有价值。

## 5. 报告结构（建议）

```
# 目标：<文件名>（<格式/架构>）
## 结论（3–5 条，带证据）
## 目标画像（哈希、格式、入口、段、提供器）
## 关键路径（函数链 + 地址）
## 行为清单（网络/文件/进程/加密/持久化，逐条带证据）
## 与上一版的差异（如有）
## 未解与限制
## 附录：证据 ID / 原始命令 / 备注
```

## 6. 交付前检查

- 每个结论能回溯到工具结果或证据 ID。
- observed / derived / inferred 分清。
- 超时、截断、提供器不支持、间接调用未解析都写进限制。
- 没有落到证据里的“发现”不要写进结论。
