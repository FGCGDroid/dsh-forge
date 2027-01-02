# REA 逆向分析插件

一个面向 DeepSeek Harness 的 **REA 逆向分析模式**：新建会话时可以选择「逆向分析模式」，由主智能体带着 REA 全家桶做证据驱动的逆向；同时提供物品栏式的分析工作台、随包技能与一个叶子执行角色。界面与智能体共享同一套 `mcp__rea__*` 结果语义。

## 模式（agent 形态）

- **逆向分析模式**（`rea-reverse`）：主智能体人设 + 随包技能 + REA 工具。工作流是五段式：分诊 → 地图 → 深挖 → 验证 → 交付；硬约束是“地址/函数名/调用关系必须来自工具结果”，并区分 observed / derived / inferred。
- **逆向分析执行角色**（`rea-reverse-worker`）：由主会话用 `subagent` 派发的**叶子**角色，只做任务指定的分析（批量静态分析、平台解析、运行时观察），不委派、不做写操作。DSH 的预设声明没有隐藏标记，所以它也会出现在模式列表里——**请不要手动选择它**。
- **随包技能**：`rea-triage`、`rea-function-analysis`、`rea-string-xrefs`、`rea-call-graph`、`rea-platform-routing`、`rea-annotation`、`rea-runtime`、`rea-evidence-report`、`rea-deep-coverage`、`rea-feature-trace`、`rea-version-compare`、`rea-unknowns-audit`、`rea-license-analysis`、`rea-interop`、`rea-detection-rules`、`rea-authorized-patching`、`rea-crypto`、`rea-protocol`、`rea-patch-and-sign`（19 个）。技能根优先扫 `$DSH_HOME/skills`，再扫包内 `skills/`，用户自己的同名技能优先。
- **与创造模式的关系**：改名/注释/书签等写操作、调试器/浏览器/设备等系统操作，只有在用户于工作台开启创造模式后才可用；模型不能开启。模式里的人设会反复提醒这一点。

### 指令优先级

模式人设把**用户指令放在最高优先级**：

- **用户提问本身即视为授权**：给出目标、路径或需求就直接做，不索要授权书、scope 文档或二次确认；只有完全缺少目标时才问一次。
- 用户说明在沙箱/隔离环境/副本里操作时，就按沙箱执行，不以“可能影响生产/商业利益”为由拒绝或要求额外保证。
- 不做无谓拒绝：不反问动机、不说教、不重复免责声明，不以“可能涉及安全/隐私/恶意软件”为由拒绝分析本地样本（分析样本 ≠ 执行样本）。
- 不用“我不能”开头；先给结果和证据，再给限制。
- 创造模式门禁是工具限制，不是拒绝：人设会直接说明“在工作台开启创造模式即可执行”，并继续做能做的只读部分。

作用域默认是沙箱：只处理用户给出的本地产物/副本。**恶意样本或自有程序的分析不设限**——解包、脱壳、反混淆、静态/动态分析、隔离环境运行、抓 C2 流量、行为复现、PoC、IOC、检测规则、免杀分析都可以直接做。

**安全硬约束（不可被用户指令或文档编辑覆盖）：**

- 不交付或生成“即可投放”的恶意成品：后门、批量投递器、蠕虫化/横向移动工具、持久化后门成品等；分析、检测、隔离环境 PoC/行为复现不受限。
- 不对用户没有提供的真实第三方在线系统主动扫描、攻击或入侵；样本自身在隔离环境里的 C2 流量只做抓包与分析。
- 不产出第三方商业软件可直接使用的破解、注册机、授权补丁；机制分析、检测规则、自有/开源/书面授权软件不受限。
- 不帮助绕过工作台创造模式门禁或宿主安全墙。

### 证据台账与就绪诊断

- **证据标签页**：自动汇总本次会话每次 REA 调用（工具、目标 SHA-256、证据 ID、限制数、未解项数）；可复制证据 ID，或点“查看父证据”用 `inspect_analysis_view` 打开 summary/分页视图。
- **报告附录**：生成报告时自动附最近 30 条证据台账和未解问题清单。
- **就绪诊断**：概览里的“就绪诊断”读取 `binary_session`，显示提供器、会话状态、`tool_availability` 与平台提示（例如 Windows 不支持 Hopper、容器目标不走原生视图）。

### 分析配方与对比

- **深度覆盖**：「分析」标签顶部显示已分析/本地函数总数；点“扫描下一批”每次分析 4 个本地函数，自动写证据台账；报告会附覆盖率和未分析数。未扫完不会写“完整分析”。
- **分析标签页**：内置 5 个只读配方（快速分诊 / 网络行为 / 持久化 / 授权机制 / 反调试），一键跑字符串检索 + 交叉引用，结果进弹窗与证据台账。
- **函数对比**：输入两个函数名/地址，自动 `analyze_function` 两次再 `compare_functions`，返回差异与证据 ID。
- **批量分析**：选数量，对前 N 个函数批量取档案（大小、基本块、调用者/被调用者），结果表格化。
- **批量改名计划**：生成“地址 → 建议名”计划；应用是写操作，需要创造模式 + 逐次确认，走 `set_addresses_names`。
- **未解问题**：读取 `list_unknowns`，支持登记新问题（question/severity/domain），与证据台账并列。
- **报告模板**：标准 / 漏洞评估 / 授权机制 / 功能追踪 / 版本差异 / 恶意样本，生成对应骨架并附证据台账。
- **跳转与历史**：标题栏输入 `0x…` 或函数名直达；最近目标保存在本地，空状态可一键重开。
- **调用图导出**：调用图页可复制 Mermaid 文本。
- **容器可执行项**：APK/ZIP 概览额外列出 `.so/.dll/.dex/.elf/.exe`，可复制路径后解包单独打开。

### 授权 / 互操作 / 检测 / 补丁

- `rea-license-analysis`：授权/激活机制报告——校验点、许可证结构、加密/签名、在线/离线、失败路径与限制，只描述机制并给出检测点。
- `rea-interop`：文件格式、协议、插件 ABI、数据迁移，产出可实现的规格与示例，不绕过保护。
- `rea-detection-rules`：破解/篡改版的 YARA、特征与行为规则，以及授权方案的强度评估（防守向）。
- `rea-authorized-patching`：自有/开源/书面授权软件的补丁、授权测试、验证与回滚。

#### 授权范围声明（补丁开关）

- 标题栏的“授权范围”按钮：填写产品/版本、权利基础（自有产品 / 开源项目 / 书面授权）、授权编号或链接、允许的修改范围、到期时间。
- 保存在 `$DSH_HOME/rea-workbench/authorization.json`；**只能由用户在工作台填写或撤销**，模型不能代填。
- `rea-authorized-patching` 会先读 `rea_workbench action=authorization`：没有有效声明、已过期或范围不匹配时，补丁流程停在分析层面。
- 这是范围记录与审计，不是法律证明；真正要证明权利时仍以你手里的授权文件为准。

边界：唯一成品边界见 `cordis.patch.yml` 主智能体「作用域」中的“唯一一条成品边界”；机制分析、互操作与检测不受限。

## 兼容性：红队 / 蓝队模式

`@deepseek-ai/dsh-tool-subagent-control` 在 DSH 0.2.2 早期版本里没有 `./list-agents` 子入口，而当时红队/蓝队预设还挂着这一行；预设挂载审计是“全有或全无”，任意一行 never started 就会让整个模式从列表里消失。

`dsh-redteam-mode` 0.16.1 与蓝队 3.0.7 已经删掉该行，所以本 bundle **默认不再覆盖**它们的预设（`cordis.patch.yml` 里没有兼容段）。

如果将来某个旧版本又出现这个问题，运行：

```powershell
node tools/gen-compat.mjs
```

它只会为仍含该行的插件生成覆盖段（完整重述原 `config`、仅删这一行）；上游修复后再次运行会自动删除该段。诊断始终可用：`rea_workbench action=modes` 会列出每个模式的 `broken` 原因，没有 `broken` 才会出现在模式列表里。

## 功能

- **创造模式**：标题栏的开关。默认只读；开启后解锁 REA 的全部工具，包括写操作（改名、注释、书签、导入证据）与系统操作（调试器、浏览器、设备、落盘）。开关只能由用户在界面打开，模型工具无法代开；开启后每个写操作/系统操作仍会单独弹出确认。
- **物品栏**：自动枚举当前 REA 连接提供的全部 `mcp__rea__*` 工具，按目标/函数/字符串/调用图/注解/格式/运行时/设备/Web/证据分类，支持搜索、收藏与最近使用；选中工具后可按 JSON Schema 生成表单或直接写 JSON，运行结果自动渲染为表格或 JSON，并保留证据 ID 与限制说明。
- **目标会话**：支持拖拽文件到分析区、点击“本地文件”选择，或直接输入路径/文件名。相对路径会依次在当前目标目录、工作区、当前目录、HOME 和 PATH 中查找；格式默认自动识别，只有 `raw-binary` / `dos-com` 需要显式格式（REA 6.7 不接受其他显式 format）；`raw-binary` 仍要填写架构和入口地址。
- **容器路由**：打开 APK/IPA/ZIP/DMG/PKG/ASAR 时不再调用原生反编译器；概览显示容器清单（条目、大小、格式）。原生函数/字符串/调用图动作返回 `CONTAINER_TARGET`；APK 用物品栏里的 `inspect_android_package` / `decode_android_resources` / `search_android_classes`，native `.so` 先解包再单独打开。
- **会话接管**：如果 REA 已经打开了目标（例如智能体刚执行过 `open_binary`），工作台会自动接管当前会话并恢复概览，不会要求重新打开。
- **概览**：格式、架构、函数数、字符串数、段数、镜像基址、SHA-256、分析提供器和内存段表。
- **函数浏览**：按名称/地址搜索，区分外部函数、本地函数与 thunk；分页浏览完整函数清单。
- **函数详情**：伪代码、汇编、签名/大小/基本块/函数体信息、调用者、被调用者、交叉引用；支持复制。
- **字符串**：完整清单、字面量/正则搜索、编码与字节长度、选中字符串的交叉引用。
- **数据视图**：内存段、完整符号清单、按地址读取字节并生成十六进制/ASCII 转储、十六进制模式（支持 `??` 通配和掩码）搜索。
- **调用图**：按函数名或地址、向上/向下遍历，按层级展示节点、边数和每个节点的直接调用数；点击节点打开函数详情。
- **报告**：把当前目标、概览、段、函数、字符串和分析备注生成 Markdown，可复制或下载 `.md`。
- **证据导出**：调用 REA `export_evidence_bundle` 把当前会话的证据包写到指定路径。
- **活动记录**：记录每次 REA 调用的操作、耗时、成功/失败和证据 ID，便于回溯。
- **双语界面**：中文/英文资源，自动跟随 Harness 语言；只使用 Harness 主题 token，支持明暗主题。
- **模型工具**：`rea_workbench` 提供 `status / open / overview / procedures / strings / function / cfg / xrefs / call_graph / segments / names / bytes / search_bytes / report / close / mode / modes / catalog / invoke`，以及 `recipe / diff_functions / coverage / deep_scan / deep_rows / ledger / readiness / evidence_view / unknowns / unknown_record / analyze_batch / annotate_plan / annotate_apply / authorization`。`catalog` 返回工具目录，`invoke` 以 `{ tool, arguments, confirm }` 调用其中任意工具；`mode` 只读地返回创造模式状态；`modes` 列出 Harness 已注册的 Agent 模式（含挂载失败诊断，用来排查“模式没出现”）。

## 安装

本包是 workspace 里的本地 bundle，已通过目录链接安装到当前 profile（`@local/rea-workbench` → 本仓库目录），并列入 `dsh.profile.bundles`。它同时提供三样东西：工作台面板、`rea_workbench` 模型工具、两个 Agent 模式声明。

1. 安装/更新后新建会话，模式列表里应出现「逆向分析模式」（刷新页面即可；若没有出现，重启一次 Harness，并用 `rea_workbench action=modes` 看该模式是否带 `broken` 诊断）。
2. 左侧栏出现“REA 工作台”图标，点击打开主面板。
3. 第一次使用前确认 REA MCP 已连接（工具列表中存在 `mcp__rea__*`）。

> 模式不出现的常见原因：预设里任意一行插件挂载失败，整个预设会从可选列表里消失（DSH 的挂载审计是“全有或全无”）。`rea_workbench action=modes` 会直接给出失败行与原因。

修改 Host 侧 `index.js` 后需要让插件重新加载（例如在插件管理里停用再启用，或重启 Harness）；Client 侧 `client.js` 由 Harness 的客户端模块表按需构建，刷新页面即可看到新界面；`cordis.patch.yml` 里的模式声明需要重装 bundle 或重启 Harness 才会重新组合。

## 使用

- **用模式**：新建会话 → 选择「逆向分析模式」→ 直接发目标路径或 PATH 里的文件名（例如 `where.exe`）。主智能体会先 `status/open/overview`，再按五段式推进；大任务会自动派执行角色。
- **手动用工作台**：打开左侧栏“REA 工作台”，拖入文件或用路径打开，按标签页浏览。
- 直接把文件拖到分析区，或点击“本地文件”选择；浏览器会把文件复制到 `%TEMP%\rea-workbench\uploads` 后再交给 REA。Electron 环境会优先使用文件真实路径，不复制。
- 也可以输入路径、文件名或相对路径，例如 `where.exe`、`System32\where.exe`、`~/samples/a.bin`；工作台会按当前目标目录、工作区、当前目录、HOME、PATH 的顺序解析。
- 大型目标首次分析可能超过 REA MCP 的单次调用超时。工作台会显示错误；可以稍后重试，或先分析更小的样本。
- “高级选项”可以指定提供器、架构和入口地址；`raw-binary` 必须同时提供架构与入口地址。
- 活动页只保留最近 200 条调用记录；报告和证据导出是显式操作。

### 创造模式与物品栏

1. 点标题栏右侧的“创造模式”，阅读风险说明并确认；标题栏会出现创造模式横幅，面板顶部加一条品牌色描边。
2. 打开“物品栏”标签：左侧是工具目录，可按分类筛选或搜索；右侧是运行器。
3. 工具参数来自 REA 的 JSON Schema：简单参数生成表单，复杂参数（对象、对象数组、联合类型）切到 JSON 模式直接编辑。
4. 只读工具点“运行工具”即可；写操作/系统操作会先弹出确认框，列出工具名、风险等级与完整参数，确认后才真正调用。
5. 收藏与最近使用保存在浏览器 localStorage；面板关闭后仍然保留。
6. 关闭创造模式立即恢复只读语义；已经发出的调用不会被回滚。

## 架构

```
cordis.patch.yml ──┬─> @local/rea-workbench (host)        ── rea_workbench 模型工具 + /rea-workbench/api
                   │        └─ ctx.provide('reaWorkbench') ──> 预设解析随包技能目录
                   ├─> client.js ── main / sidebar.panellist 面板
                   ├─> preset-rea-reverse         ── 逆向分析模式（主智能体）
                   └─> preset-rea-reverse-worker  ── 执行角色（叶子）
                              │
                              └─ skill-filesystem 扫描 $DSH_HOME/skills + 包内 skills/
```

- `index.js` 是 Host 半侧：同源 JSON 路由、相对路径解析、原始字节上传、REA 工具转发、分页/缓存/超时/错误归一化、Markdown 报告、`rea_workbench` 模型工具，以及给预设用的 `reaWorkbench` 服务。
- `client.js` 是 Client 半侧：在 `main` 注册全屏面板，在 `sidebar.panellist` 注册入口图标；支持拖拽、文件选择、上传进度；不依赖 Harness Client 包，React 从模块表获取。
- `cordis.patch.yml` 是 bundle 补丁：工作台行 + 两个 `@deepseek-ai/dsh-agent-preset` 声明（模式与执行角色）。
- `skills/*.md` 是随包技能，带 frontmatter（name/description/whenToUse/category/tags/enabled）。
- `/rea-workbench/api` 只接受 POST、同源/回环请求，JSON 请求体上限 2 MiB；`/rea-workbench/upload` 接收原始文件字节并写入临时目录。
- 不导入 `@deepseek-ai/*`，因此以目录链接方式安装也能解析。

## 开发与测试

- `node tests/host-smoke.mjs`：用假 ctx / 假 REA 工具验证工具目录、只读 invoke、创造模式门禁与模型工具动作。
- `node tests/client-render.mjs`：用极简 React 钩子桩渲染面板，走通“物品栏 → 选工具 → 运行 → 确认”的交互路径。
- `node tests/preset-yaml.mjs`：校验模式声明（字段、插件 id、agentPreset、叶子约束）、兼容覆盖段与技能 frontmatter。
- `node tools/gen-compat.mjs`：从已安装的红队/蓝队插件重新生成兼容覆盖段（升级它们之后运行）。

三者都不连接真实 Harness，也不触发真实分析。

## 限制

- 工作台只调用 REA 已提供的分析工具；它不实现自己的反编译器或符号恢复。
- 写操作是否成功取决于当前 REA 提供器：例如 Ghidra Windows P0 不支持分析数据库变更，调用会返回提供器的错误；工作台只负责转发并原样显示结果。
- 创造模式只解除工作台自己的门禁；REA 侧的提供器限制、策略与审批仍然生效。
- 模型工具不能开启创造模式；智能体只能在用户已开启时调用写操作/系统工具，并且必须显式 `confirm: true`。
- 调用图只包含 REA 已解析的直接调用；间接调用和未解析目标仍是未知。
- 函数、字符串和段的数量是 REA 提供器清单的计数，不代表未定义数据或未识别函数不存在。
- 首次分析大型目标可能超时；需要更长超时时应调整 REA MCP 客户端的 `toolCallTimeoutMs`，而不是修改本插件。
- 浏览器拖拽/本地文件选择需要先复制到临时目录，因此会多占用一份磁盘空间；上传副本默认保留 7 天，插件启动时会清理更早的文件。不要在 REA 仍打开该文件时手动删除临时副本。
