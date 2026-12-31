# ADAPTER SDK（适配器接入）

规格 §7.1 生命周期 + §7.2 清单字段。本文档区分两层：声明清单注册表用于记录外部工具元数据，**登记不等于实现或可用**；真正可执行的是宿主显式注册给 `ForgeService` / `AdapterRegistry` / `ToolExecutor` / `forge_rea` 的可信执行器，或 DSH 原生子智能体。插件本身仍不内置 Ghidra/JADX/Frida/Playwright 可执行 Adapter。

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

### 可执行 Adapter 与统一 JSON Schema

`ForgeService.registerAdapter(name, adapter)` / `apply(ctx, {adapters})` 注册的执行器需要 `execute(task, options)` 与 `verify(output, task, options)`，可选：

```js
{
  version: '1.0.0',
  inputSchema: { type: 'object', required: ['role', 'title'], properties: {
    role: { type: 'string' }, title: { type: 'string' }, stage: { type: 'string' },
  } },
  outputSchema: { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } } },
  validateInput: async (task) => true,       // 与 inputSchema 同时生效
  validateOutput: async (output) => true,    // 与 outputSchema 同时生效
  healthCheck: async () => ({ available: true }),
  async execute(task, { signal, execution, context }) { return { ok: true } },
  async verify(output) { return output.ok === true },
  async cancel(execution, reason, context) { return { confirmed: true } },
  async collectArtifacts(executionId, context) { return [] },
  async shutdown(context) {},
}
```

- 输入校验在 authorize/execute 前，输出校验在 verify 前；Schema 或钩子失败即拒绝，不自动重试。
- 支持的关键字：`type / enum / const / oneOf / anyOf / pattern / minLength / maxLength / minimum / maximum / exclusiveMinimum / exclusiveMaximum / minItems / maxItems / items / required / properties / additionalProperties`（对象或 false）。未支持关键字被忽略，不等同完整 JSON Schema draft。
- `ToolExecutor` 的 operation 同样支持 `inputSchema/outputSchema` 或旧的 `validateInput/validateOutput`（至少提供其中一种），并保持健康、授权、并发槽位与审计。
- `createDshReaProvider` 的 operations 使用相同约定，支持 `allowedTools` 限制一个能力可选择的 MCP 工具、`prepareInput` 预处理参数，以及固定 `agent` 或按调用解析的 `agentFor(context)`。`createDshReaWorkbenchProvider` 是内置六能力映射；当前 DSH 已安装 `dsh-rea-workbench` 时 `apply()` 自动注册它（`autoReaTools:false` 可关闭），默认 `reaAuthorizer` 只放行本地分析与只读工具，写/系统工具需宿主授权并遵守工作台门禁。
- Runtime 的 `ResourceScheduler` 与 `WorkspaceWriteLocks` 控制并发额度与写阶段串行，均为进程内；不替代 OS/容器隔离或跨进程锁。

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
