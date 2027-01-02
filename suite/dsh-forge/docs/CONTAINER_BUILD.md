# 隔离构建检查

`dsh-forge/container-build` 提供 `createContainerBuildAdapter`。它只在显式授权后，通过本地 Docker 服务运行宿主预定义的命令。镜像必须使用 SHA-256 摘要固定并提前加载。接口不会自动拉取镜像。

## 使用条件

- 使用可信的 Linux 容器镜像和本地 Docker 服务。Windows 使用 Docker Desktop 的 Linux 容器模式。
- 在互不包含的研究目录与构建目录中准备数据。仅构建目录下的 `app` 会**只读**挂载至容器的 `/work`。
- 容器以非 root 用户运行，禁用网络、丢弃能力、使用只读根文件系统并设置内存、CPU 和进程数限制。
- 宿主负责确认镜像可信、构建目录权限适当且不含机密。Linux 上需让容器用户能够访问该目录。
- 接口拒绝工作区内的符号链接、硬链接和特殊文件。宿主须防止其他进程在检查和挂载之间修改目录。
- 每次执行在宿主临时目录创建空的专用输出目录，仅该目录可写挂载至 `/out`；容器不能修改宿主构建目录。
- `artifactRoot`（默认系统临时目录）必须存在且不能位于 `/work` 内。输出目录在返回前删除。

## 接入

调用方提供镜像摘要、固定命令和授权函数。命令的第一个参数必须为容器内的绝对路径。执行请求只能选择预定义操作。
授权会在工作区扫描前和输出目录准备后各验证一次；第二次授权收到 `operation / image / argv / argvHash / outputDirectory`，拒绝时不会创建容器并清理已建输出目录。

运行结果包含退出码、标准输出、标准错误与宿主生成的 `artifacts` 清单（相对路径、大小、SHA-256、媒体类型）。只有退出码为 0 才导出产物；导出后由宿主重新枚举并校验路径、大小、类型（`allowedArtifactTypes`，默认 `.json/.txt/.log/.xml/.md/.csv`）、文件数、总量与哈希，不信任容器自报的清单。默认内容策略拒绝包含 NUL 字节的产物伪装，可用 `validateArtifactContent` 宿主钩子追加策略。`verify(output)` 要求退出码为 0 且清单结构有效。Runtime 调用 `execute` 时传入 executionId；校验后的产物内容在清理输出目录前保存在内存交接区，`collectArtifacts(executionId)` 一次性返回并交给 Runtime 的 DurableStore 登记。超时或取消时接口清理本次容器与输出目录；清理失败会报错并给出容器名称，清理/产物校验事件通过 `audit` 回调输出。

## 验收

普通测试使用模拟 Docker 调用，覆盖参数、授权、链接拒绝和清理。GitHub Actions 的 Ubuntu 任务使用固定摘要的 Node 镜像执行真实验收。也可在部署机器上运行同一测试，验证该环境的配置。

```powershell
$env:FORGE_CONTAINER_TEST_IMAGE = '本地镜像名@sha256:实际的64位摘要'
node tests/real-container/smoke.mjs
```

测试检查研究目录不可见、根文件系统不可写、构建目录只读、`/out` 导出经宿主校验以及网络接口受限。镜像中的 Node 路径如有不同，可设置 `FORGE_CONTAINER_NODE_PATH`。

此接口是独立构建 Adapter，尚未由 `ForgeService` 默认注册；宿主需自行将可信实现接入 Runtime 并提供独立验证。它只隔离通过它启动的进程。DSH 宿主、其他工具和宿主文件系统仍需独立控制权限。容器运行时和镜像也属于可信计算基础。真实容器测试需要在具备上述条件的环境中执行。
