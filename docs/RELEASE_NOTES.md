# 发布说明

## v1.0.3 — 2026-12-10

**修掉 CLI 经 junction 调用时静默不执行的问题。**

### 根因

```js
// 1.0.2
if (resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) main()
```

DSH 用 **junction** 把包链进 profile。此时 `process.argv[1]` 是
`…\profiles\desktop\node_modules\dsh-forge\src\cli\index.mjs`（链接路径），
而 `import.meta.url` 已解析成真实路径 `…\dsh-forge\dsh-forge\src\cli\index.mjs`。
两者 `resolve` 后仍不相等 → `main()` 从未被调用 → **CLI 什么都不输出、退出码 0**，
看起来像"命令没反应"，实际是入口判断失效。

### 修复

两侧都过 `realpathSync` 再比较，并抽成可测函数 `isDirectInvocation()`。

### 防回归

`tests/unit/cli-entry.test.mjs`（4 项）：
- 真实路径 → true
- 被 import → false
- argv[1] 为空 → false 且不抛错
- **建一个 junction 指向包根，经链接路径调用 → 必须仍判定为直接执行**

创建不了 junction 时该用例 `skip` 并说明原因，不冒充通过。

### 制品

见附件 `dsh-forge-1.0.3.tgz` 与 `.sha256`。

## v1.0.2 — 2026-12-10

**修掉一个致命缺陷：预设能显示，但 `forge` 工具从未注册。**

### 根因

`cordis.patch.yml` 只插了**预设行**，没有插**挂载本包 Host 插件**的行：

```yaml
# 错误（1.0.0 / 1.0.1）
- insert:
    - id: preset-forge
      name: '@deepseek-ai/dsh-agent-preset'   # 只插了预设
```

预设行由 `dsh-agent-preset` 消费，所以模式列表里能看到「深锻·合集」；
但本包的 `index.js` 从未被加载，`ctx.tools.register('forge')` 也从未执行。
对照 `dsh-craft-anything-mode` 的 patch，它在同一 `insert` 里还有第二行
`- id: craft-gate / name: 'dsh-craft-anything-mode'`——那才是挂载自己的行。

### 修复

```yaml
- insert:
    - id: preset-forge
      name: '@deepseek-ai/dsh-agent-preset'
    - id: dsh-forge-host
      name: 'dsh-forge'        # 挂载自己，注册 forge 工具与 dshForge 服务
```

### 防回归

- `scripts/validate-patch.mjs` 现在要求 `insert` **恰好两行**，并检查 `dsh-forge-host` 存在且 `name` 正确
- 新增 `tests/integration/apply.test.mjs`：用 ctx 桩调用 `apply()`，断言
  「注册了 `forge` 工具」「提供了 `dshForge` 服务」「注册包在 `ctx.effect` 里」「注册的工具真能执行」
- 测试数 95（原 90 + 5）

### 制品

见附件 `dsh-forge-1.0.2.tgz` 与 `.sha256`。

## v1.0.1 — 2026-12-10

修一个真实的挂载风险，并统一 Node 版本声明。

### 修复

- **预设里的两条 `!!js` 表达式不再依赖 Node 22.3+**
  之前它们在 `try` 之外直接调用 `process.getBuiltinModule`（Node 22.3 起才有）。
  若 DSH 宿主运行时低于该版本，表达式会抛错，而**任何一行 `!!js` 抛错都会让整个预设挂载失败**（模式从列表消失）。
  现在改为：有 `process.getBuiltinModule` 就用它，否则用 `require`，两者都没有则回退 `dshHomePath('skills')`，
  全程包在 `try/catch` 内。`scripts/check-skill-dirs.mjs` 增加第三种场景（模拟老 Node）实测通过。

### 变更

- `engines.node` → `>=22`（测试使用 `--test-isolation=none`，该参数 22.8 起提供）
- `doctor` 阈值同步为 22，提示里写明原因
- `docs/CONTRIBUTING.md` → `>= 22.8`
- `.github/workflows/ci.yml` → `node-version: '22'`

### 制品

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dsh-forge-1.0.1.tgz` | 见附件 | 见 `dsh-forge-1.0.1.tgz.sha256` |

## v1.0.0 — 2026-12-10

第一个可分发版本。合集层（预设 + Shared Core + Security Core）完整；两个产品由各自仓库提供。

### 制品

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `dsh-forge-1.0.0.tgz` | 54.7 KB（解包 160.3 KB，52 个文件） | `df5de07e20eeeac1761db60d910869dc3efc13c056e532d569a7415f5332c391` |

**没有编译步骤**：ESM 源码直接运行，`npm pack` 只是按 `package.json` 的 `files` 收集文件。
包里不含 `tests/`、`vendor/`、`node_modules/`。

### 内容

- `cordis.patch.yml` — 预设 `forge`「深锻·合集」，16 行，不复制两个产品的行
- `index.js` + `src/` — 20 个模块：契约、状态机、策略、审批、审计、路径、配额、超时、不可信内容、日志、错误、报告、CLI、适配器注册表
- `schemas/` — 8 份 JSON Schema（Project / Task / Run / Evidence / Artifact / Report / PolicyDecision / AdapterManifest）
- `docs/` — 9 份交付物（审计、威胁模型、架构、安全策略、适配器 SDK、测试计划、发布门禁、用户指南、贡献指南）
- `examples/` — 最小示例（`run-demo.mjs`，不装 DSH 可跑）
- `scripts/` — 拉取产品、校验预设、校验技能目录、密钥自查、渲染演示图

### 安装

```bash
# 方式一：从发布包（本页附件）
pnpm add file:C:/path/to/dsh-forge-1.0.0.tgz

# 方式二：从源码目录
pnpm add link:C:/Users/86186/dsh-forge/dsh-forge
```

装完重启 DSH，新建会话时选择 **深锻·合集**。

### 校验

```bash
# 哈希（Windows）
Get-FileHash .\dsh-forge-1.0.0.tgz -Algorithm SHA256
# 期望：DF5DE07E…32C391
```

源码侧自检（不含在发布包内）：

```bash
node scripts/validate-patch.mjs   # 预设 16 行、未复制产品行
node scripts/check-skill-dirs.mjs # 三个 !!js 表达式零抛错
node src/cli/index.mjs doctor     # 环境与适配器状态
node --test --tests=...           # 90 项测试
```

### 已知限制

| 项 | 状态 |
|---|---|
| 沙箱 / 进程隔离 | ❌ 不存在（靠宿主/OS/容器） |
| 适配器执行（jadx/ghidra/adb/frida/playwright） | ❌ 全部 `not-implemented` |
| 持久化 | ❌ 任务状态随进程消失 |
| 报告格式 | JSON / Markdown（HTML/SARIF 明确不支持） |
| 平台 | ✅ Windows 11 x64 实测；Ubuntu / macOS 未验证 |
| 与真实 DSH 会话联调 | ⬜ 待重启验证 |

### 回滚

```bash
pnpm remove dsh-forge
```

回滚不删除任何审计数据（本插件不写工程目录）。

### 升级

包版本 `1.0.0`；下一个版本按 `docs/RELEASE_CHECKLIST.md` 的门禁走。
破坏性变更会升主版本，并在本文件记录迁移方式。
