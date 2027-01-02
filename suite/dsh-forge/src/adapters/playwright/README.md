# Playwright 适配器（未实现）

- id: `playwright`
- 角色：浏览器观测与截图（CRAFT-F-005，P1）
- 声明能力：READ, EXECUTE, NETWORK
- 状态：**not-implemented**

## 为什么没实现

需要浏览器二进制与渲染管线；本插件不下载浏览器。

规格 §7.3 明确写着「适配器排序是建议，不代表当前仓库已具备相应接口」。
所以这里只登记能力声明（`src/adapters/declared.js`），**不提供 execute 实现**。

## 实现它需要什么

- 浏览器可执行文件路径与版本记录
- 截图与 DOM 快照作为 Artifact
- 网络请求全部经过策略（默认关闭出站）

## 验收条件

对一个授权页面产出可复现的截图与结构快照，并记录浏览器版本。

## 现状

- 清单与生命周期在 `src/adapters/registry.js`（只能按 initialize → healthCheck → describeCapabilities → validateInput → execute → collectArtifacts → shutdown 推进）
- 能力声明在 `src/adapters/declared.js`（`execute: null`）
- 调用它会得到 `DEPENDENCY` 类错误（未安装）或明确的「未实现」，不会假装跑过
