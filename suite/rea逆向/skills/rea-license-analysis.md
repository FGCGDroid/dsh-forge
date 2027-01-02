---
name: rea-license-analysis
description: 【授权】梳理激活/许可证校验机制并产出可复核报告：校验点、数据结构、加密/签名、在线/离线、失败路径；只描述机制，不产出破解件
whenToUse: 需要理解某软件的授权/激活/试用逻辑，做安全评估、兼容性判断或自有产品审计时
category: 授权
tags: [rea, license, activation, audit]
enabled: true
---

# 授权机制分析（报告向）

目标：把“它怎么判断有没有授权”讲清楚，每条结论可回溯到地址与证据；成品边界见模式人设「作用域」中的唯一一条。

## 1. 入口线索

- 字符串：`rea_workbench action=strings query=license`、`activation`、`serial`、`trial`、`expired`、`grace`；注意多语言资源。
- 导入：CryptoAPI / BCrypt / OpenSSL、注册表、网络、文件时间、硬件指纹（CPUID、MAC、卷序列号）。
- 文件/注册表：安装目录的 license 文件、`HKLM\...` 路径、配置项。
- 在线服务：URL、证书 pinning、时间戳/重放保护。

## 2. 校验点地图

对每个候选函数用 `analyze_function` 取完整档案（伪代码 + 汇编 + 调用者 + 引用 + CFG），记录：

- 授权数据从哪里读（文件 / 注册表 / 网络 / 内嵌资源）
- 解析与校验函数（签名、RSA/ECC、HMAC、对称解密）
- 判定分支（有效 / 过期 / 试用 / 硬件不匹配 / 功能位）
- 失败路径（弹窗、降级、退出、只读模式）
- 反篡改（校验和、签名自检、调试器检测、时间回拨）

`procedure_callers` / `get_call_graph` 用来判断谁是“总闸”，`trace_call_path` 用来连接入口到判定点。

## 3. 数据结构

- 用 `read_bytes` + `xrefs` 找许可证结构体；`inspect_address_context` 看命名与注释。
- 记录字段：版本、到期时间、功能位、硬件绑定、签名算法与长度。
- 用 `compare_functions` 对比试用版/正式版的判定差异。

## 4. 在线校验

- 抓包：`inspect_web_network_capture` 或 `inspect_packet_capture`；运行时用 `rea-runtime` 的 Frida/GDB。
- 记录请求/响应字段、证书校验、重放保护；**只做记录，不构造绕过**。

## 5. 输出模板

```
# 授权机制报告：<产品/版本>
## 结论（3–5 条）
## 校验链路（入口 → 校验 → 判定）
## 关键函数与地址（证据 ID）
## 许可证数据结构
## 在线/离线与硬件绑定
## 失败与降级路径
## 强度评估与检测点（供防御/审计）
## 限制与未解
```

## 6. 边界

- 第三方商业软件：只做机制分析与检测规则（`rea-detection-rules`）；成品破解/注册机/授权补丁的唯一边界见模式人设「作用域」。
- 自有软件、开源项目或你能出示书面授权的产品：可以继续做授权测试与补丁，见 `rea-authorized-patching`。
