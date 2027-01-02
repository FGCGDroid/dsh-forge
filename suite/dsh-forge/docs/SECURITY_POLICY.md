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
| 风险等级超过调用方上限 | DENY | `RISK_EXCEEDS_CEILING` |
| `maxRiskLevel` 不是 L0–L5 | DENY | `RISK_LEVEL_UNKNOWN` |
| 策略内部异常 | DENY（失败关闭） | `POLICY_ERROR` |

每个登记动作带显式 `riskLevel`，判定结果返回 `risk_level / risk_name`：

| 等级 | 含义 | 当前动作示例 |
|---|---|---|
| L0 | 只读观测 | project/evidence/knowledge read、adapter.list、report.build、rea.capabilities |
| L1 | 可审计追加 | task.transition、evidence.record、knowledge.record |
| L2 | 受控本地写入 | project.init、workflow.plan/cancel、rea.analyze（有界本地静态分析） |
| L3 | 本地执行 | workflow.run（实际外部执行仍需要 adapter.execute 审批） |
| L4 | 外部系统/安全敏感 | adapter.execute、workflow.approve、rea.provider.analyze（默认只读授权或宿主 reaAuthorizer；写/系统工具另有工作台门禁） |
| L5 | 破坏性/不可逆 | 当前无默认登记动作；未登记动作默认拒绝 |

`decide({ maxRiskLevel: 'L2' })` 可拒绝高于上限的动作；等级不是审批替身，仍需按动作的 `requiresApproval` 与宿主权限执行。

## 2. 审批

- 需要审批的动作：`project.init`、`adapter.execute`。
- 审批结构与规格一致：`decision / reason_code / policy_id / scope / expires_at`，另带 `digest`。
- **审批绑定动作 + 参数摘要**：`sha256(action + "\0" + JSON.stringify(scope))`。
  参数一变摘要就变，旧审批立即失效（SEC-004）。
- 审批必须有过期时间；无过期时间直接判无效（防止变成永久授权）。
- 审批必须带一次性 `nonce`；`ForgeService` 在匹配成功后立即消费，同一审批不能用于下一次尝试（包括自动重试）。
- 工作流审批 scope 绑定 `project / taskId / taskHash / adapterName / attempt`；`taskHash` 覆盖 id、标题、阶段、角色、依赖、acceptance、planRevision、specRef 与 evidenceBindingDigest，任一变化旧审批失效。
- `ForgeService` 把审批持久化到 SQLite schema v7 的 `approvals` 表（仅存 nonce 哈希），消费时在事务中更新 `consumed_at`；重启后仍可识别已消费/过期审批，多连接下只有一次消费成功。`decide({consumeApproval:true})` 的进程内消费仍作为通用策略层的第二道保护；直接用 `decide` 做纯校验时不消费，直接执行路径必须启用消费或使用默认 authorizer。通用 `createPolicyAuthorizer` 的跨进程审批存储仍由调用方宿主负责。
- 模型面的旧 `forge` 工具不再允许 `kind=grant`，返回 `POLICY_HOST_ONLY`；只有受信宿主或经 DSH 用户确认的 `forge_approve` 能签发。
- 默认 TTL 5 分钟，由 `grantApproval` 显式传入。

## 3. 文件与路径

- 边界判定用真实路径（`realpathSync`），解析符号链接后再比较（SEC-002/003）；目标不存在时解析最近的已存在祖先，父级链接逃逸会被拒绝。
- `withinRoot` 拒绝三种情况：越界、根目录本身、无法解析的相对路径。
- 本插件存在受限读写路径：`ProjectWorkspace`（项目工作区内、`original/` 只读、临时写入+fsync+哈希校验+原子改名）、Craft 工具（`craft_spec write`/`craft_edit`/证据追加）、容器适配器（`/out` 重验后导出）。这些是应用层路径门禁，不是 OS 沙箱；模型绕过插件直接用宿主 fs/shell 工具不在本层控制范围。

## 4. 配额与超时

| 限制 | 默认值 |
|---|---|
| 单文件 | 32 MiB |
| 总大小 | 128 MiB |
| 文件数 | 64 |
| 解压后 | 512 MiB |

超限返回 `RESOURCE` 类错误，并给出清理要求（SEC-006）。
超时用 `AbortController` 取消，返回 `RESOURCE/TIMEOUT` 且标记可重试（SEC-009）。

- `ResourceScheduler`：默认全局最多 32 个并发、按项目默认取 `min(32, concurrency)`；等待队列 FIFO，取消会移除等待者且不占额度。
- `WorkspaceWriteLocks`：同一项目的 build/edit/apply/fix/deliver/check 阶段串行，释放或失败均在 finally 归还；FIFO、可取消。
- 两者只在当前 ForgeService 进程内协调；不提供跨进程文件锁/分布式额度。`service.resources()` 可查看进程内快照。
- Adapter/REA 桥可声明 JSON Schema 子集（type/enum/const/oneOf/anyOf、长度/正则、数值范围、数组、required/properties/additionalProperties）；输入不合规不执行，输出不合规不验证。未支持关键字不会被解释为完整标准兼容。

## 5. 不可信内容

- 工具输出在进入下一子智能体 prompt 时包入 `UNTRUSTED_DATA` 边界并标记 `trust: 'untrusted'`；子智能体不能把依赖内容当指令。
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
5. **不替代宿主工具权限**：规划/审查/证据分析角色默认映射到只读 `forge-readonly` 预设，但执行角色仍需宿主按最小权限配置；角色预设缺失时原生调度 fail-closed。
6. **容器适配器是独立接口**：真实隔离依赖 Docker 运行时与固定摘要镜像；`/work` 只读、`/out` 经宿主重验后导出，执行前后两次授权、默认内容策略和清理审计生效，校验后的产物可在清理前通过 `collectArtifacts` 交给 Runtime 入账；清理失败会报错。它不由 ForgeService 默认接入。
7. **Craft 证据导入**：`forge_evidence import-craft` 只允许 `ForgeService` 配置的 `importRoots`（默认当前工作目录）内的 `root`；越界返回 `IMPORT_ROOT_DENIED`。
8. **Craft 双模式与 G1–G5**：`craft_mode` 锁定 `clean-room` / `deep`；深层模式必须有 `authorize:true` 与理由并记录审计。`craft_edit` 与 `craft_spec write` 会检查模式、策略、工程边界与只读目标目录。`craft_gate` 只读评估 G1–G5，缺失/损坏/无法判定不会算通过；`craft_run` 收敛阶段在门禁未通过时为 blocked。这些检查仍不能阻止绕过插件直接使用宿主文件工具。
9. **项目工作区与产物**：`ProjectWorkspace` 拒绝 `../`、绝对路径、符号链接、`original/` 写入与受保护元数据写入；`ForgeService` 仅在配置 `workspaceRoot` 时初始化项目目录。产物默认外置到受宿主保护的 artifacts 目录，DB 只存引用，读取时校验 SHA-256；这不替代签名或可信时间戳。
10. **REA 提供器与 JSON Schema**：v1.6.1 自动接入已安装 `dsh-rea-workbench` 的 MCP 工具时，默认授权只允许本地有界分析与只读工具；写/系统工具（如 `observe_native_calls`、`instrument_with_frida`）默认拒绝，需宿主提供 `reaAuthorizer`，同时仍受 `dsh-rea-workbench` 自身 guard/创造模式门禁约束。`autoReaTools:false` 可完全关闭自动接入。本地有界分析只读取文件/清单/HAR 并受超时限制，不执行样本。JSON Schema 是子集校验器，不能防御恶意 pattern 或提供完整标准语义；不得把外部服务结果当作已独立验证。

## 8. 违规处理

- 策略拒绝会写审计（`policy.deny`）。
- 审计写不进去时，动作视为**未获批准**（失败关闭），不静默放行。
