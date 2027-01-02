---
name: rea-protocol
description: 【协议】从本地抓包还原协议帧、字段与状态机，产出可实现规格
whenToUse: 有 PCAP/HAR/qlog/SAZ，或需要还原 C2/更新/授权协议的字段与流程时
category: 协议
tags: [rea, protocol, pcap, har, websocket]
enabled: true
---

# 协议还原

目标：把一串请求/响应变成“帧结构 + 字段含义 + 状态机 + 证据”。

## 1. 输入

- 本地文件：`.pcap/.pcapng` 用 `inspect_pcap_capture`；`.har/.saz/.qlog` 用 `inspect_web_network_capture`。
- 先看端点、DNS、TLS SNI、HTTP URI、WebSocket 帧；记录时间、方向、长度。
- 只看用户提供的抓包；不要主动连接真实第三方服务。

## 2. 分层

1. **传输**：TCP/UDP/QUIC、端口、TLS 版本与 SNI。
2. **帧**：长度前缀、magic、版本、类型、序号、校验。
3. **字段**：按偏移列字段，标出定长/变长、大小端、编码（UTF-8/UTF-16/varint）。
4. **状态机**：握手 → 认证 → 请求 → 响应 → 心跳/重连；画出状态与触发条件。
5. **加密**：结合 `rea-crypto` 判断哪些字段是密文、密钥/IV 从哪来。

## 3. 验证

- 用同一会话的多条记录交叉验证字段边界；用不同长度的包验证变长字段。
- 无法从抓包确定的字段标 `unknown`，不要编造语义。
- 需要时用 `bytes` 看原始字节，用 `search_bytes` 找 magic/长度前缀。

## 4. 交付格式

```
## 帧结构
| 偏移 | 长度 | 字段 | 类型 | 说明 |
## 流程
1. ...（证据：请求 #N / 帧 #M）
## 未解
- ...
```

## 边界

- 只分析用户提供的抓包或自有/授权环境。
- 不提供对未提供第三方在线系统的主动扫描、重放攻击或入侵工具。
