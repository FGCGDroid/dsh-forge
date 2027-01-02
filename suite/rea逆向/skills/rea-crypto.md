---
name: rea-crypto
description: 【密码】识别样本里的加密/编码/哈希原语，定位密钥与调用点，输出可复核的证据而不是猜算法
whenToUse: 遇到乱码字符串、加密配置、网络密文、注册码或许可证签名时
category: 密码
tags: [rea, crypto, xor, aes, rc4, hash]
enabled: true
---

# 加密与编码

目标：把“这里加密了”变成“用了什么原语、密钥从哪来、在哪调用、证据是什么”。

## 1. 先找线索

- 字符串：`AES`、`RC4`、`ChaCha`、`CBC`、`GCM`、`base64`、`hex`、`SHA256`、`MD5`、`RSA`、`ECDSA`、`bcrypt`。
- 导入：`CryptEncrypt` / `CryptDecrypt` / `BCrypt*` / `EVP_*` / `CCCrypt` / `MessageDigest`。
- 常量：AES S-box、RC4 初始化、SHA 初始向量、RSA 指数 `65537`、自定义魔数。
- 用法：`rea_workbench action=strings` + `xrefs`；`search_bytes` 找 S-box/常量；`bytes` 看密钥区。

## 2. 确认调用链

- 对候选函数用 `analyze_function` 取伪代码/汇编/调用者/被调用者。
- 区分：编码（Base64/Hex）、压缩（zlib/gzip）、哈希（单向）、对称加密（有密钥）、非对称（公私钥）。
- 密钥来源：硬编码、配置、派生（KDF）、协议协商、系统 API。能定位就写地址与证据 ID；不能定位就写“未知”，不要猜。

## 3. 验证

- 用 `bytes` 取密文/密钥区，手工或脚本解一段已知明文验证；不能验证就标 `inferred`。
- 用 `compare_functions` / 版本对比确认算法是否变化。
- 每次结论写清：算法、模式、填充、IV/nonce、密钥来源、证据 ID、限制。

## 4. 交付格式

```
## 加密原语
- 算法/模式：
- 密钥来源：
- 调用点：0x...（证据 ev_...）
- 已验证/未验证：
## 限制
```

## 边界

- 只分析用户提供的样本或自有/授权软件。
- 不提供第三方商业软件的密钥提取成品、破解授权或绕过许可的完整工具。
