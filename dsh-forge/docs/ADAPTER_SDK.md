# ADAPTER SDK（适配器接入）

规格 §7.1 生命周期 + §7.2 清单字段。本文档描述**当前真实可用的接入方式**：
你可以登记清单、推进生命周期；但**不能执行**——本插件不提供执行层。

## 1. 清单字段（§7.2）

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✅ | 唯一标识，`^[A-Za-z][A-Za-z0-9._:-]*$` |
| `name` | ✅ | 展示名 |
| `version` | ✅ | 外部工具版本 |
| `capabilities` | ✅ | 非空，取值 `READ/WRITE/EXECUTE/NETWORK/SYSTEM` |
| `permissions` | ❌ | 对宿主声明的权限；**不得超出 capabilities** |
| `inputs` | ✅ | 输入 Schema 引用（对象） |
| `outputs` | ✅ | 输出 Schema 引用（对象） |
| `timeouts` | ✅ | `{ execute_ms: 正整数 }` |
| `license` | ✅ | 外部工具的许可证 |
| `source` | ✅ | 来源（仓库或下载地址），便于校验 |
| `status` | ❌ | `not-implemented / experimental / stable` |

JSON Schema：`schemas/adapter-manifest.schema.json`。

## 2. 生命周期（§7.1）

```
initialize → healthCheck → describeCapabilities → validateInput
           → execute → collectArtifacts → shutdown
```

- **只能按序推进**；跳步返回错误并说明"下一个应为 X"。
- `cancel` 不是阶段：用 `cancel(id, reason)`，只登记不终止外部进程。

```js
import { createRegistry } from './src/adapters/registry.js'

const registry = createRegistry()
registry.register({ id: 'jadx', name: 'JADX', version: '1.5.0', capabilities: ['READ'], permissions: ['READ'],
  inputs: {}, outputs: {}, timeouts: { execute_ms: 600000 }, license: 'Apache-2.0', source: 'https://github.com/skylot/jadx' })
registry.advance('jadx', 'initialize')   // ok
registry.advance('jadx', 'execute')      // 失败：跳步
```

## 3. 接入一个新适配器（步骤）

1. 在 `src/adapters/<id>/` 建目录，写 `README.md`（为什么没实现 / 实现需要什么 / 验收条件）。
2. 在 `src/adapters/declared.js` 增加一条声明，`status: 'not-implemented'`，`execute: null`。
3. 写清单校验测试（`tests/unit/adapters.test.mjs` 里有模板）。
4. 真实现执行层时，**必须先**：审批绑定（`adapter.execute` 属需审批动作）、超时、配额、输出转 Evidence。
5. 把 `status` 改成 `experimental`，并在 `docs/RELEASE_CHECKLIST.md` 记录验证环境。

## 4. 硬性要求（缺一条就不接受）

- 命令走**参数数组**，不拼接 shell 字符串。
- 输出目录必须落在工程构建目录内。
- 失败必须返回 §12.2 的类别（`DEPENDENCY` / `ADAPTER` / `RESOURCE`），不许裸抛。
- 产物必须登记 `sha256` 与大小。
- 不得在日志里写原始密钥；错误也不得带堆栈到 UI。

## 5. 当前状态

| id | 状态 | 说明 |
|---|---|---|
| jadx | not-implemented | 需要 JDK + jadx CLI |
| ghidra | not-implemented | 需要 JDK + headless analyzer |
| adb | not-implemented | 受控动态分析，默认不启用 |
| frida | not-implemented | 风险最高，需隔离环境 |
| playwright | not-implemented | CRAFT-F-005（P1），无浏览器管线 |

`forge doctor` 会校验"没有任何适配器被标成已实现"（`auditDeclared()`）。
