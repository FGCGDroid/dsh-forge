---
name: rea-triage
description: 【分诊】打开目标后 10 分钟内建立目标画像：格式、架构、段权限、入口、导入导出与第一批可疑面
whenToUse: 刚打开一个新目标，或大型目标需要决定先看哪里时
category: 分诊
tags: [rea, triage, overview, first-look]
enabled: true
---

# 目标分诊

目标：用最少调用回答“这是什么、从哪开始、哪里有戏”。不要在这一步反编译大量函数。

## 1. 打开与基线

- 已有会话：`rea_workbench action=status`。
- 新目标：`rea_workbench action=open path=<路径>`；`format` 通常留 auto。
- 裸二进制/固件切片必须显式：`format=raw-binary architecture=x86_64 entry_point=0x1000`。
- 大型目标给更长超时（工具会按 120s 处理 open）；失败先重试一次，再换更小样本。

## 2. 一页画像

`rea_workbench action=overview`，记录：

- 格式 / 架构（PE、ELF、Mach-O、APK、IPA、ASAR、wasm、plist、directory…）
- 镜像基址、段数量、入口
- 函数数、字符串数、段数（是提供器清单的计数，不是“全部存在的东西”）
- SHA-256（后续比较与报告都要用）
- 分析提供器（Ghidra / Hopper / 其它）及其能力限制

## 3. 段与入口

- `rea_workbench action=segments`：重点看可写+可执行段、异常大小段、packer 常见段名、`.text` 之外的代码。
- 入口点优先：`procedures query=<入口地址或 main>`，再看导出表。
- `names` 过滤 `scope=external` 可以快速看导入了哪些库函数——导入表往往直接暴露行为（网络、加密、进程、注册表、文件）。

## 4. 可疑面清单（至少写 3 条）

从下面每类挑实际存在的写进工作笔记：

1. **入口/导出**：谁会被外部调用。
2. **导入密集区**：`InternetOpen`/`socket`/`Crypt*`/`CreateProcess`/`Reg*`/`VirtualAlloc` 等。
3. **字符串**：URL、路径、注册表键、错误信息、命令行参数、混淆特征。
4. **异常结构**：高熵段、重复 xor 循环、抗调试字符串、时间戳异常。
5. **平台特征**：加壳/打包器、托管代码、JS bundle、Flutter、Go/Rust、Electron。

## 5. 取舍

- 目标 > 50MB 或函数 > 2 万：先按字符串与导入定位，不要全量反编译。
- 提供器不支持某能力（例如 Ghidra Windows P0 不支持写库）：先记录限制，改用只读路径。
- 每次分诊结束给出一行结论：`<格式> / <架构> / <可疑面 1-3> / 建议下一步 <工具或技能>`。

## 不要做

- 不要在这一步猜函数作用并写进结论。
- 不要把“函数数为 0”当成“没有代码”（可能是提供器没分析或目标类型不对）。
