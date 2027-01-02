---
name: rea-detection-rules
description: 【检测】为破解版/篡改版产出 YARA/特征/行为规则，并评估授权方案的防御强度
whenToUse: 需要识别被 patch 的二进制、破解版分发、keygen 产物，或评审授权方案强度时
category: 检测
tags: [rea, yara, detection, tamper]
enabled: true
---

# 破解 / 篡改检测规则

## 1. 找篡改点

- 对比原版与被改版：`compare_functions`（伪代码/汇编/CFG）、`compare_artifacts`（文件哈希/结构）、`find_changed_behavior`（聚合同类比较）。
- 常见 patch：条件跳转改 NOP/JMP、校验函数被短路、试用计数被改、签名检查被跳过。
- `search_bytes` 找典型补丁字节（`90 90`、`EB`、`E9`）、被替换的常量、被追加的节。
- 检查节表/入口/签名/时间戳/版本资源异常；`inspect_binary_layout`、`inspect_pe_resources`。

## 2. 特征

- 字符串：破解组 banner、keygen 标题、注册机 UI 文本、异常域名。
- 结构：新增节、异常熵、导入表增删、调试目录残留。
- 行为：首次运行写 hosts、禁用更新、绕过在线校验、异常子进程。

## 3. YARA 规则模板

```yara
rule Cracked_<Product>_<Variant>
{
    meta:
        author = "<you>"
        description = "Detects a patched <product> build"
        reference = "<evidence id>"
    strings:
        $patch1 = { 90 90 90 90 }
        $banner = "cracked by" ascii wide nocase
    condition:
        uint16(0) == 0x5A4D and $banner and #patch1 > 0
}
```

- 规则必须给误报分析：在干净样本、相邻版本、正常加壳样本上测试。
- 只用必要特征；不要写“任何含 90 90 都报”的规则。

## 4. 授权方案强度评估（防守向）

- 校验是否集中、是否可绕过、是否有完整性自检、在线校验是否可重放、密钥是否硬编码。
- 输出：弱点清单 + 加固建议；**不提供绕过步骤或可用补丁**。

## 5. 输出

- 规则文件（.yar）+ 说明 + 测试结果（命中/未命中）+ 证据 ID。
- 关联样本：原始干净样本、被改样本、版本信息、SHA-256。

## 6. 边界

- 检测规则用于识别与防御；不把规则反向变成绕过工具。
- 需要分析授权机制本身时配合 `rea-license-analysis`，只出机制报告。
