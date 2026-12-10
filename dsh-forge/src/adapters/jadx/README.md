# JADX 适配器（未实现）

- id: `jadx`
- 角色：APK / DEX 反编译
- 声明能力：READ, EXECUTE
- 状态：**not-implemented**

## 为什么没实现

需要 JDK 与 jadx CLI；本插件不打包外部二进制，也不自动下载。

规格 §7.3 明确写着「适配器排序是建议，不代表当前仓库已具备相应接口」。
所以这里只登记能力声明（`src/adapters/declared.js`），**不提供 execute 实现**。

## 实现它需要什么

- 宿主能提供 jadx 可执行文件路径（配置项或探测结果）
- 输出目录落在构建目录内（CRAFT-F-004）
- 反编译产物登记为 Artifact（sha256 + 大小）

## 验收条件

对一个授权 APK 产出可追溯的源码目录与调用关系；失败时返回 DEPENDENCY 类错误而不是崩溃。

## 现状

- 清单与生命周期在 `src/adapters/registry.js`（只能按 initialize → healthCheck → describeCapabilities → validateInput → execute → collectArtifacts → shutdown 推进）
- 能力声明在 `src/adapters/declared.js`（`execute: null`）
- 调用它会得到 `DEPENDENCY` 类错误（未安装）或明确的「未实现」，不会假装跑过
