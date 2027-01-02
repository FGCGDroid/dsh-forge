# Android Debug Bridge 适配器（未实现）

- id: `adb`
- 角色：设备交互（受控动态分析）
- 声明能力：READ, EXECUTE, NETWORK
- 状态：**not-implemented**

## 为什么没实现

涉及真实设备与动态行为，规格要求作为独立受控模块；默认不启用。

规格 §7.3 明确写着「适配器排序是建议，不代表当前仓库已具备相应接口」。
所以这里只登记能力声明（`src/adapters/declared.js`），**不提供 execute 实现**。

## 实现它需要什么

- 设备授权与显式用户批准（审批绑定设备序列号）
- 拉取文件的大小与类型限制
- 所有命令走参数数组，不拼接 shell 字符串

## 验收条件

在明确授权的设备上拉取一个 APK 并记录设备指纹，全程有审计。

## 现状

- 清单与生命周期在 `src/adapters/registry.js`（只能按 initialize → healthCheck → describeCapabilities → validateInput → execute → collectArtifacts → shutdown 推进）
- 能力声明在 `src/adapters/declared.js`（`execute: null`）
- 调用它会得到 `DEPENDENCY` 类错误（未安装）或明确的「未实现」，不会假装跑过
