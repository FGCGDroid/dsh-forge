# SECURITY POLICY（安全策略）

对应规格 §6.1–§6.4。本文件是"实际执行什么"，不是愿望清单。

## 1. 默认拒绝

| 情形 | 决策 | reason_code |
|---|---|---|
| 动作未登记 | DENY | `ACTION_NOT_REGISTERED` |
| 动作为空 | DENY | `ACTION_MISSING` |
| 能力不在枚举内 | DENY | `CAPABILITY_UNKNOWN` |
| 能力未在登记表声明 | DENY | `CAPABILITY_NOT_DECLARED` |
| 声明网络但工具无 NETWORK 能力 | DENY | `NETWORK_NOT_DECLARED` |
| 声明写入但工具无 WRITE 能力 | DENY | `WRITE_NOT_DECLARED` |
| 策略内部异常 | DENY（失败关闭） | `POLICY_ERROR` |

## 2. 审批

- 需要审批的动作：`project.init`、`adapter.execute`。
- 审批结构与规格一致：`decision / reason_code / policy_id / scope / expires_at`，另带 `digest`。
- **审批绑定动作 + 参数摘要**：`sha256(action + "\0" + JSON.stringify(scope))`。
  参数一变摘要就变，旧审批立即失效（SEC-004）。
- 审批必须有过期时间；无过期时间直接判无效（防止变成永久授权）。
- 默认 TTL 5 分钟，由 `grantApproval` 显式传入。

## 3. 文件与路径

- 边界判定用真实路径（`realpathSync`），解析符号链接后再比较（SEC-002/003）。
- `withinRoot` 拒绝三种情况：越界、根目录本身、无法解析的相对路径。
- **本插件不执行文件读写**；判定函数供适配器与上层调用。

## 4. 配额与超时

| 限制 | 默认值 |
|---|---|
| 单文件 | 32 MiB |
| 总大小 | 128 MiB |
| 文件数 | 64 |
| 解压后 | 512 MiB |

超限返回 `RESOURCE` 类错误，并给出清理要求（SEC-006）。
超时用 `AbortController` 取消，返回 `RESOURCE/TIMEOUT` 且标记可重试（SEC-009）。

## 5. 不可信内容

- 工具输出一律标记 `trust: 'untrusted'`。
- 会扫描疑似指令行（`ignore previous instructions`、`rm -rf /`、零宽字符等）并**只作为观察返回**。
- **关键设计**：策略层只看"动作是否登记"，不看内容。所以注入无法改变判定（SEC-007）。

## 6. 日志与审计

- 字段严格按 §12.1：`timestamp / level / project_id / task_id / run_id / component / adapter_id / event / decision / reason_code / duration_ms / artifact_ids / redaction`。
- 脱敏规则版本 `r1`：键名命中（api_key/secret/password/token/cookie/authorization/private_key）+ 值形态命中（`gh*_`、`sk-`、`AKIA`、私钥头）。
- 审计文件 `audit/audit.jsonl`，只追加；坏行单独计数，不吞。
- `classify()` 对未知异常**不保留堆栈与原文**，只给关联 ID。

## 7. 做不到的事（不要以为是它做的）

1. **不是沙箱**：没有容器、没有低权限账户、没有 cgroup。
2. **不拦模型**：模型若用宿主的 fs/shell 工具，本插件不在链路上。
3. **不检测样本恶意性**：只保证结论有证据、状态不撒谎。
4. **不保护解析器**：不解析二进制。

## 8. 违规处理

- 策略拒绝会写审计（`policy.deny`）。
- 审计写不进去时，动作视为**未获批准**（失败关闭），不静默放行。
