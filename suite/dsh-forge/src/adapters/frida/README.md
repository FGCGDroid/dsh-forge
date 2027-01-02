# Frida 适配器（未实现）

- id: `frida`
- 角色：运行时插桩
- 声明能力：READ, EXECUTE, SYSTEM
- 状态：**not-implemented**

## 为什么没实现

风险最高：可改变目标进程行为。规格把它列为后续独立模块，当前不实现。

规格 §7.3 明确写着「适配器排序是建议，不代表当前仓库已具备相应接口」。
所以这里只登记能力声明（`src/adapters/declared.js`），**不提供 execute 实现**。

## 实现它需要什么

- 沙箱化运行环境（非 Root、无凭证、受限网络）
- 脚本白名单与输出上限
- 明确的「仅授权目标」前置声明

## 验收条件

在隔离环境中对自有样本完成一次插桩，并能证明没有外联。

## 现状

- 清单与生命周期在 `src/adapters/registry.js`（只能按 initialize → healthCheck → describeCapabilities → validateInput → execute → collectArtifacts → shutdown 推进）
- 能力声明在 `src/adapters/declared.js`（`execute: null`）
- 调用它会得到 `DEPENDENCY` 类错误（未安装）或明确的「未实现」，不会假装跑过
