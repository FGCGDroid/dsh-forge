---
name: rea-unknowns-audit
description: 【未解】审计当前未解问题：登记、更新、证据化关闭，输出“已回答/部分回答/仍未解”的清单
whenToUse: 报告收尾、复盘中，或需要确认“还有什么没查清”时
category: 证据
tags: [rea, unknowns, audit, evidence]
enabled: true
---

# 未解问题审计

目标：把“还不知道什么”变成可追踪、可关闭的清单，而不是在报告里含糊带过。

## 1. 读取当前未解问题

- `mcp__rea__list_unknowns`：列出当前 residual unknown 头（可用 status/severity/domain 过滤）。
- `rea_workbench action=ledger`：查看本次会话里带未解项/限制的工具结果。
- 区分：`open`、`investigating`、`blocked`、`contradicted`、`resolved`。

## 2. 登记新问题

- 用 `record_unknown` 记录问题、severity、domain、需要的 authority/confidence/environment，以及支撑/反对证据 ID。
- 问题要具体可验证，例如“间接调用 0x401000 的目标是否可解析”，不要写“还有未知”。
- 每登记一条，都要能在下次审计时判断是否已解决。

## 3. 关闭问题

- `update_unknown` 带当前 revision；revision 过期先重读，不要盲重试。
- 只有**合格的观察证据**才能 `verify_unknown_resolution`；分析推断不算关闭。
- 被证据反驳的问题标 `contradicted`，并记录反驳证据。

## 4. 对照原始清单

- 把开工时的问题逐条标记：已回答 / 部分回答 / 仍未解。
- 对“部分回答”写清缺哪一块证据；对“仍未解”写清阻塞原因（提供器不支持、需要运行时、需要外部服务）。
- 不要把“没查到”写成“不存在”；写明搜索边界。

## 5. 输出

```
# 未解问题审计
## 已回答（证据 ID）
## 部分回答（缺口）
## 仍未解（阻塞原因 / 下一步）
## 已关闭（关闭证据）
## 证据台账摘要
```

## 6. 边界

- 未解问题不是失败；隐瞒未解才是。
- 关闭需要证据，不能因为“看起来像”就标 resolved。
