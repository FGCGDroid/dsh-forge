---
name: rea-interop
description: 【互操作】研究文件格式、协议、插件 ABI 与数据交换，产出可实现的规格说明；不绕过保护机制
whenToUse: 需要读写某软件的数据格式、对接协议、写插件或迁移数据时
category: 互操作
tags: [rea, format, protocol, abi]
enabled: true
---

# 互操作研究

目标：拿到“怎么读写 / 怎么对接”的可实现规格，用自己的代码实现，而不是复制对方实现。

## 1. 文件格式

- `inspect_artifact` 看容器；`inspect_binary_layout` / `inspect_macho` 看结构；`inspect_pe_resources` 看资源。
- 从读写函数入手：字符串里的扩展名 / 魔数 / MIME；`search_bytes` 找魔数；`xrefs` 找解析函数。
- 用 `analyze_function` 读序列化逻辑：字段顺序、长度前缀、对齐、校验和、压缩/加密层。
- 产物：字段表 + 示例 hexdump + 读写伪代码（自己实现，不抄源码）。

## 2. 协议

- 抓包：`inspect_pcap_capture`、`inspect_web_network_capture`；必要时 `inspect_packet_fields` 查字段名。
- 从 `send`/`recv` 调用点回溯序列化；记录消息头、长度、序列号、心跳、TLS。
- 不绕过认证/授权：只描述协议与字段；遇到加密通道就记录算法与密钥来源，不构造解密绕过件。

## 3. 插件 ABI / SDK

- 导出表、虚表、回调注册、结构体布局：`inspect_native_api`、`inspect_native_dispatch_metadata`；Apple 平台用 `inspect_macho` / `analyze_swift_types`。
- 产物：ABI 头文件草案 + 最小示例 + 版本兼容说明。

## 4. 数据迁移

- 对比旧版/新版：`compare_artifacts`、`compare_functions`、`compare_application_versions`；确认字段增删。
- 写转换脚本前先用样本验证；保留原始文件与校验和。

## 5. 输出

- 规格文档：格式/协议/ABI、字段表、示例、边界情况（空值、超大值、未知版本）。
- 采样代码：读取器/写入器/适配器，用自己的实现。
- 限制：未覆盖的分支、未知压缩/加密、版本差异。

## 6. 边界

- 不绕过 DRM/授权校验；遇到加密的数据格式，只记录算法与密钥来源，不产出解密绕过件。
- 输出以规格和示例为主，不复制对方代码。
