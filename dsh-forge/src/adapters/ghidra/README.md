# Ghidra 适配器（未实现）

- id: `ghidra`
- 角色：二进制静态分析
- 声明能力：READ, EXECUTE
- 状态：**not-implemented**

## 为什么没实现

需要 JDK 与 headless analyzer；启动成本高，必须先做进程隔离与超时控制。

规格 §7.3 明确写着「适配器排序是建议，不代表当前仓库已具备相应接口」。
所以这里只登记能力声明（`src/adapters/declared.js`），**不提供 execute 实现**。

## 实现它需要什么

- headless 分析脚本与项目目录管理
- 进程超时与内存上限（RESOURCE 类错误）
- 输出（函数/交叉引用）转为 Evidence，而不是直接当结论

## 验收条件

对一个小型 ELF 产出函数清单与调用图，证据可回溯到地址。

## 现状

- 清单与生命周期在 `src/adapters/registry.js`（只能按 initialize → healthCheck → describeCapabilities → validateInput → execute → collectArtifacts → shutdown 推进）
- 能力声明在 `src/adapters/declared.js`（`execute: null`）
- 调用它会得到 `DEPENDENCY` 类错误（未安装）或明确的「未实现」，不会假装跑过
