# 跨进程工作区锁

默认的 WorkspaceWriteLocks 只协调同一进程。需要多个 ForgeService 进程访问同一项目时，宿主可为各实例设置相同的 workspaceLockDbPath。

```js
import { ForgeService } from 'dsh-forge/forge-service'

const service = new ForgeService({
  dbPath: 'forge-data/forge.db',
  workspaceLockDbPath: 'forge-data/workspace-locks.db',
})
// 使用 service 后调用 await service.shutdown()。
```

## 行为

- 锁数据库须位于可信的本地磁盘。所有参与进程必须使用同一文件及同一项目锁键。不同数据库之间不会协调。
- 锁通过 SQLite 原子更新获取，包含所有者、递增 fencing token 和过期时间。持有者定期续租，进程崩溃后其他进程可在租约到期后获取。
- 运行时把 workspaceFence 传给执行器。续租失败会发送取消信号并请求执行器停止；任务转为暂停，并记录取消确认情况。
- Runtime 为写阶段提供任务专属 `context.workspaceLease`，并在存在 BuildWorkspace 时提供绑定租约的 `context.buildWorkspace`。其 `write()` 在最终重命名前检查租约，并与新租约获取通过同一 SQLite 写事务互斥。
- `ProjectWorkspace.writeFile(path, content, { lease: context.workspaceLease })` 也可使用该机制，租约项目键须匹配。过期、释放或已被替换的租约无法发布文件。
- 保护范围仅限上述受控写入。直接使用 fs、外部进程和未传租约的写入不会自动校验令牌，仍需通过权限或隔离限制。执行器应检查取消信号。
- 同一物理工作区须使用同一项目键。锁不限制未接入的进程直接写文件，也不提供跨机器分布式锁。

## 验证

运行 `node --test tests/unit/process-locks.test.mjs`。测试覆盖进程互斥、崩溃后恢复、过期令牌拒绝、受控文件发布和四个进程对共享计数器的写入。
