# 最小示例（规格 §13.2：提供最小示例项目，在隔离环境中完成首次运行）

## 1. 跑一遍契约（不需要装进 DSH）

```bash
node examples/run-demo.mjs
```

它会依次演示：
1. `schema` 枚举
2. 校验一条合法证据与一条非法证据
3. 任务状态机走一遍正常路径 + 一次非法迁移
4. 策略判定（未登记 → DENY；写操作 → 待审批；签发审批后放行）
5. 报告构建与渲染（Markdown）

**不联网、不执行外部工具、不写任何文件。**

## 2. 装进 DSH 后

1. 新建会话，选 **深锻·合集**
2. 说："用 `forge action=schema` 告诉我证据状态有哪几种"
3. 再说："校验这条证据：……"

## 3. 示例工程（手工创建）

```jsonc
// craft.json
{ "mode": "clean-room" }
```

```jsonc
// investigation/evidence.jsonl（一行一条）
{"schema_version":"1.0","id":"ev-000001","source":{"product":"craft"},"claim":"设置页有 3 个输入框","status":"OBSERVED","timestamp":"2026-12-10T00:00:00Z","location":{"path":"capture/settings.png"},"limitations":[]}
```

这两份文件由**产品包**（`dsh-craft-anything-mode`）消费；本插件只做契约校验。
