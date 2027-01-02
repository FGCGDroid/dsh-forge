# 来源与致谢

`@local/rea-workbench` 是本次会话中为当前 Harness profile 编写的本地插件，不是从插件市场、GitHub 仓库或 npm 包复制/下载的成品。

## 参考与改编

- **DeepSeek Harness 官方插件文档与模板**：bundle manifest、`cordis.patch.yml`、Client `window.__ModuleLoader__`、`main` / `sidebar.panellist` 的 slot 注册方式。
- **`dsh-blue-team-mode`（MIT）**：同源 JSON 路由中 `sendJson`、`readBody`、`sameOrigin` 这类通用桥接写法。
- **`dshmarket`（MIT）**：`main` 面板与 `sidebar.panellist` 图标成对注册、切换面板的通用模式。

## 没有复制的部分

- 没有复制上述插件的业务逻辑、页面布局、品牌资源、数据库层或预设。
- 没有复制 REA MCP 服务端代码；插件只是通过 `ctx.tools` 调用 `mcp__rea__*` 工具。
- 图标 `icon.svg` 为本插件绘制；界面样式只使用 Harness 主题 token。

## 说明

当前包是 `private: true` 的本地 bundle，通过目录链接安装。如果之后要公开发布，建议补充正式的 `LICENSE` 文件，并在其中保留上述 MIT 项目的版权与许可声明。
