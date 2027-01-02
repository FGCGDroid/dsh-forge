---
name: rea-function-analysis
description: 【深挖】用 analyze_function 档案 + 伪代码/汇编/调用者/被调用者/引用/CFG 把一个函数读透，并区分业务逻辑与库垫片
whenToUse: 已锁定候选函数，需要判断它做什么、参数是什么、和谁交互时
category: 函数
tags: [rea, function, decompile, cfg]
enabled: true
---

# 单函数深挖

## 先取档案，不要只看伪代码

```
rea_workbench action=function procedure=<名称或地址>
```

一次返回：伪代码、汇编、签名/大小/基本块、callers、callees、xrefs。需要更完整的原生档案时：

```
mcp__rea__analyze_function { "procedure": "<名称或地址>" }
```

`analyze_function` 还带：完整函数体范围、comments、references、引用的字符串/名字、CFG 块、native API 边界。优先用它做“函数级结论”。

## 读的顺序

1. **签名与调用约定**：参数个数/类型、返回值；`procedure_info` 可看 locals 与 stack 布局。
2. **伪代码骨架**：先抓分支与循环，别逐行读。标记：输入校验、循环边界、错误路径、分发 switch。
3. **汇编核对**：伪代码丢信息时（调用约定、内联汇编、间接跳转、结构体偏移）用 `procedure_assembly` 或 `read_function_instructions`。
4. **调用关系**：`procedure_callers` / `procedure_callees` 决定它是不是入口点或工具函数。
5. **数据引用**：`procedure_references` / `xrefs` 找它用了哪些全局数据与字符串。
6. **基本块**：`basicblock_count` 异常大 → 可能是分发器或混淆；结合 CFG 看是否平坦化。

## 判断“这是什么”

- 库函数/编译器垫片：签名眼熟、无业务字符串、被大量调用、代码短。
- 业务逻辑：有明确字符串/错误码、结构体访问、协议字段、状态机。
- 加密/编码：常量表（S-box、魔数）、循环位移、xor 链；先找常量再找算法。
- 网络/协议：`send/recv`、长度字段、序列化；结合字符串与端口。
- 恶意行为：进程注入、持久化、反调试、C2 字符串；**只记录证据，不执行样本**。

## 证据写法

每条结论带：

- 函数地址/名称 + 证据 ID（工具返回的 `evidenceId`）
- 关键指令或伪代码行（例如“0x401120 调用 CryptEncrypt”）
- 标注 observed / derived / inferred
- 限制：伪代码是否被截断、间接调用是否未解析

## 常见坑

- `procedure_pseudo_code` 可能返回空：先确认函数有可分析函数体（`procedure_info` 的 length / blocks）。
- Ghidra 的 terminal-call 假设可能截断函数体，工具会在 limitations 里说明——别把截断当成函数结束。
- 外部函数地址常是 `EXTERNAL:` 前缀，不能当本地地址读字节。
- 同一函数可能有多个别名；用 `procedure_address` 归一化后再比较。
