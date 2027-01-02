---
name: rea-annotation
description: 【写操作】在创造模式下改名/写注释/加书签，并立刻读回验证；模型不能自行开启创造模式
whenToUse: 用户要求整理命名、记录分析结论到目标数据库，或需要把结论固化在地址上时
category: 写操作
tags: [rea, annotate, rename, comment, bookmark, creative]
enabled: true
---

# 写操作与命名规范

## 前置条件（缺一不可）

1. 用户在 **REA 工作台** 标题栏开启了“创造模式”（面板显示创造模式横幅）。
2. 你在 `rea_workbench action=mode` 看到 `creative.enabled: true`。
3. 你是本次操作的用户确认方：**模型不能开启创造模式**，也不要用“已经开启”去假设。

写操作在原生工具里属于 `write` 风险；通过 `rea_workbench action=invoke` 调用时仍会要求 `confirm: true`，
并且每一次都应先向用户说清“改哪个地址/名字/注释”。

## 常用写工具

| 动作 | 工具与参数 |
| --- | --- |
| 重命名一个地址 | `set_address_name { "address": "0x401000", "name": "parse_config" }` |
| 批量重命名 | `set_addresses_names { "names": { "0x401000": "parse_config", "0x401120": "load_key" } }` |
| 写函数注释 | `set_comment { "address": "0x401000", "comment": "..." }` |
| 写行内注释 | `set_inline_comment { "address": "0x401010", "comment": "..." }` |
| 改名+注释一次完成 | `annotate_native_function { "procedure": "0x401000", "name": "parse_config", "comment": "...", "inline_comment": "..." }` |
| 加书签 | `set_bookmark { "address": "0x401000", "name": "entry-of-config" }` |
| 删书签 | `unset_bookmark { "address": "0x401000" }` |
| 读书签 | `list_bookmarks` |

## 命名规范（建议）

- 函数：`verb_object`，例如 `parse_config`、`decrypt_payload`、`send_beacon`。
- 全局数据：`g_` 前缀，例如 `g_key_table`。
- 未知但重要：`sub_<地址>_TODO`，不要硬编一个像真的名字。
- 注释第一行写结论，第二行写证据（证据 ID 或关键指令）。

## 验证（必须）

- 改完立刻读回：`comment` / `inline_comment` / `list_bookmarks` / `procedure_info`。
- 读回不匹配、工具报错：**不要重试同一个写操作超过 2 次**；记录错误并告诉用户。
- Ghidra Windows P0 **不支持数据库变更**：这类调用会返回提供器错误，如实报告，不要把它当成“已经改名”。

## 边界

- 只改**当前打开的目标**；不要顺手改别的地址。
- 不要用写操作“试探”未知内容；先读清楚再改。
- 写操作不能撤销时，先在报告/笔记里记录原值（旧名字、旧注释）。
