---
name: rea-string-xrefs
description: 【检索】字符串/字节/符号到引用的三角定位：从关键词找到代码，再从代码找到数据
whenToUse: 已知关键词（URL、错误信息、注册表键、魔数）或需要从数据反推代码时
category: 检索
tags: [rea, strings, xrefs, bytes]
enabled: true
---

# 从字符串到引用

## 1. 先缩小，再列全量

```
rea_workbench action=strings query=<关键词> mode=literal
```

- 关键词优先用：域名、路径片段、错误信息、注册表键、命令行开关、协议字段。
- 正则模式用于批量：`(?i)https?://`、`(?i)token|apikey|secret`。
- 编码与字节长度在结果里；长字符串可能被截断，必要时改用原生 `search_strings` 拿 provider 原文。

## 2. 找引用

```
rea_workbench action=xrefs address=<字符串地址>
```

- 得到引用地址后：`rea_workbench action=function procedure=<引用所在函数>`。
- 需要判断引用类型（读/写/调用）时用 `mcp__rea__inspect_native_instruction { "address": "<引用指令地址>" }`。
- 字符串被多处引用时，先看引用函数是否在同一模块/同一功能簇，再决定从哪进。

## 3. 字节定位

```
rea_workbench action=search_bytes pattern="48 8B ?? ?? 89" mask="FF FF 00 00 FF"
```

- 魔数、常量表、特征字节都适合；`??` 是单字节通配。
- 命中后 `action=bytes address=<命中地址> length=256` 看上下文；`bytes` 返回十六进制，工作台会渲染成 hexdump。
- 搜索范围大时用原生 `search_bytes` 的 `start` / `end` / `cursor` 分页，避免一次拉太多。

## 4. 地址与名字

- `mcp__rea__address_name { "address": "<地址>" }`：这个地址有没有名字。
- `mcp__rea__inspect_address_context { "address": "<地址>" }`：名字、所属函数、注释、书签一次看全。
- `mcp__rea__address_to_file_offset { "address": "<地址>" }`：需要回到文件偏移（补丁、对比、取证）时用。
- `mcp__rea__find_xrefs_to_name { "name": "<符号名>" }`：按名字找引用，比按地址更稳。

## 5. 判断噪声

- 编译器/运行时字符串（RTTI、异常、格式化模板）通常不是业务线索；先排除。
- 同一字符串在多个函数出现时，找“最像入口”的那个：有参数校验、有错误分支、调用链更深。
- 字符串可能来自资源/配置而不是代码；用 xrefs 为空来确认（空 xrefs ≠ 不存在，只是没有直接引用）。

## 输出

给主会话一张小表：`字符串 → 地址 → 引用函数 → 结论（业务/库/噪声）→ 证据 ID`。
