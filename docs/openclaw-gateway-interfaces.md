# OpenClaw Gateway 接口索引

本文档记录 ClawX 对接 OpenClaw Gateway 时需要关注的对外接口。

来源基于 `C:\Users\61588\Documents\OpenClaw` 的源码调查：

- RPC/WS 方法注册：`src/gateway/server-methods-list.ts`
- RPC 分发：`src/gateway/server-methods.ts`
- HTTP 路由：`src/gateway/server-http.ts`
- 协议 schema：`src/gateway/protocol/schema/*`

## 使用原则

1. 有领域接口时，优先使用领域接口。
2. 局部配置保存使用 `config.patch`。
3. 只有保存完整、未脱敏配置时才考虑 `config.apply`。
4. 不要把 `config.get` 返回的配置直接传给 `config.apply`。
5. `config.get` 会返回脱敏值，例如 `__OPENCLAW_REDACTED__`，该值不是合法配置数据。

## Config 写入语义

| 方法 | 用途 | 注意 |
| --- | --- | --- |
| `config.get` | 读取配置快照和 hash | 返回内容会脱敏，适合拿 `baseHash` |
| `config.patch` | 局部 merge patch | 设置页和小范围配置变更优先使用 |
| `config.apply` | 全量配置替换 | 只能用于完整、未脱敏配置 |
| `config.set` | 全量写配置 | 不走 `apply/patch` 的重载语义，常规 UI 不优先使用 |
| `config.schema` | 读取完整配置 schema | 用于动态表单 |
| `config.schema.lookup` | 查询某个配置路径 schema | 用于局部配置 UI |

## RPC / WebSocket 方法

Gateway 方法通过 WebSocket request frame 调用。

### Health / Logs / Doctor

| 方法 | 说明 |
| --- | --- |
| `health` | Gateway 健康状态 |
| `status` | Gateway 运行状态 |
| `logs.tail` | 拉取日志尾部 |
| `doctor.memory.status` | 记忆诊断状态 |
| `doctor.memory.dreamDiary` | Dream diary 诊断 |
| `doctor.memory.backfillDreamDiary` | 回填 dream diary |
| `doctor.memory.resetDreamDiary` | 重置 dream diary |
| `doctor.memory.resetGroundedShortTerm` | 重置 grounded short-term memory |
| `doctor.memory.repairDreamingArtifacts` | 修复 dreaming artifacts |
| `doctor.memory.dedupeDreamDiary` | dream diary 去重 |

### Usage

| 方法 | 说明 |
| --- | --- |
| `usage.status` | 用量状态 |
| `usage.cost` | 成本统计 |
| `sessions.usage` | 会话用量，已注册但未在方法列表 advertised |
| `sessions.usage.timeseries` | 会话用量时间序列，已注册但未 advertised |
| `sessions.usage.logs` | 会话用量日志，已注册但未 advertised |

### TTS / Talk

| 方法 | 说明 |
| --- | --- |
| `tts.status` | TTS 状态 |
| `tts.providers` | TTS provider 列表 |
| `tts.enable` | 启用 TTS |
| `tts.disable` | 禁用 TTS |
| `tts.convert` | 文本转语音 |
| `tts.setProvider` | 设置 TTS provider |
| `talk.config` | Talk 配置 |
| `talk.speak` | Talk 播放 |
| `talk.mode` | Talk 模式 |

### Config / Setup

| 方法 | 说明 |
| --- | --- |
| `config.get` | 读取脱敏配置快照 |
| `config.set` | 写入完整配置 |
| `config.apply` | 应用完整配置并按变更路径触发 reload/restart |
| `config.patch` | 应用局部配置 patch 并按变更路径触发 reload/restart |
| `config.schema` | 配置 schema |
| `config.schema.lookup` | 配置路径 schema |
| `config.openFile` | 打开配置文件，已注册但未 advertised |
| `wizard.start` | 启动配置向导 |
| `wizard.next` | 向导下一步 |
| `wizard.cancel` | 取消向导 |
| `wizard.status` | 向导状态 |
| `update.run` | 运行更新 |

### Approvals

| 方法 | 说明 |
| --- | --- |
| `exec.approvals.get` | 执行审批配置 |
| `exec.approvals.set` | 写入执行审批配置 |
| `exec.approvals.node.get` | 节点执行审批配置 |
| `exec.approvals.node.set` | 写入节点执行审批配置 |
| `exec.approval.get` | 获取单个执行审批 |
| `exec.approval.list` | 执行审批列表 |
| `exec.approval.request` | 请求执行审批 |
| `exec.approval.waitDecision` | 等待执行审批决定 |
| `exec.approval.resolve` | 处理执行审批 |
| `plugin.approval.list` | 插件审批列表 |
| `plugin.approval.request` | 请求插件审批 |
| `plugin.approval.waitDecision` | 等待插件审批决定 |
| `plugin.approval.resolve` | 处理插件审批 |

### Models / Commands / Tools

| 方法 | 说明 |
| --- | --- |
| `commands.list` | 命令列表 |
| `models.list` | 可用模型列表 |
| `models.authStatus` | Provider 认证状态 |
| `tools.catalog` | 工具目录 |
| `tools.effective` | 当前会话真实可用工具 |

### Agents

| 方法 | 说明 |
| --- | --- |
| `agents.list` | Agent 列表 |
| `agents.create` | 创建 Agent，包含目录和 identity 等副作用 |
| `agents.update` | 更新 Agent 基础属性 |
| `agents.delete` | 删除 Agent，并清理绑定，可选择删除文件 |
| `agents.files.list` | Agent workspace 文件列表 |
| `agents.files.get` | 读取 Agent workspace 文件 |
| `agents.files.set` | 写入 Agent workspace 文件 |
| `agent` | 发起运行时 Agent 任务 |
| `agent.identity.get` | 获取 Agent identity |
| `agent.wait` | 等待 Agent run 完成 |
| `send` | 发送消息 |
| `message.action` | 消息动作 |
| `wake` | 唤醒 |

Agent 配置 CRUD 应优先用 `agents.*`。

只有领域接口无法覆盖的 Agent 结构化配置，再使用 `config.patch`。

### Skills

| 方法 | 说明 |
| --- | --- |
| `skills.status` | 技能状态 |
| `skills.search` | 技能市场搜索 |
| `skills.detail` | 技能详情 |
| `skills.bins` | 技能 bin 列表 |
| `skills.install` | 安装技能 |
| `skills.update` | 更新技能启停、apiKey、env 或远端技能 |

技能安装、启停和单项配置优先使用 `skills.*`。

### Channels / Web Login

| 方法 | 说明 |
| --- | --- |
| `channels.status` | 通道状态 |
| `channels.logout` | 通道登出 |
| `web.login.start` | Web 登录开始，动态通道方法 |
| `web.login.wait` | 等待 Web 登录，动态通道方法 |

通道状态和登录登出优先用领域接口。

通道配置仍通常使用 `config.patch`。

### Sessions / Chat

| 方法 | 说明 |
| --- | --- |
| `sessions.list` | 会话列表 |
| `sessions.subscribe` | 订阅会话 |
| `sessions.unsubscribe` | 取消订阅会话 |
| `sessions.messages.subscribe` | 订阅会话消息 |
| `sessions.messages.unsubscribe` | 取消订阅会话消息 |
| `sessions.preview` | 会话预览 |
| `sessions.compaction.list` | 压缩检查点列表 |
| `sessions.compaction.get` | 获取压缩检查点 |
| `sessions.compaction.branch` | 从压缩检查点创建分支 |
| `sessions.compaction.restore` | 恢复压缩检查点 |
| `sessions.create` | 创建会话 |
| `sessions.send` | 发送会话消息 |
| `sessions.abort` | 中止会话运行 |
| `sessions.patch` | 修改会话元数据 |
| `sessions.reset` | 重置会话 |
| `sessions.delete` | 删除会话 |
| `sessions.compact` | 压缩会话 |
| `sessions.resolve` | 解析会话，已注册但未 advertised |
| `sessions.steer` | 会话 steer，已注册但未 advertised |
| `sessions.get` | 获取会话，已注册但未 advertised |
| `chat.history` | WebChat 历史 |
| `chat.abort` | WebChat 中止 |
| `chat.send` | WebChat 发送 |
| `chat.inject` | 注入聊天事件，已注册但未 advertised |

### Node / Device / Cron

| 方法 | 说明 |
| --- | --- |
| `node.pair.request` | 请求节点配对 |
| `node.pair.list` | 节点配对列表 |
| `node.pair.approve` | 批准节点配对 |
| `node.pair.reject` | 拒绝节点配对 |
| `node.pair.verify` | 验证节点配对 |
| `node.rename` | 节点重命名 |
| `node.list` | 节点列表 |
| `node.describe` | 节点详情 |
| `node.pending.drain` | 清空 pending |
| `node.pending.enqueue` | 加入 pending |
| `node.pending.pull` | 拉取 pending |
| `node.pending.ack` | 确认 pending |
| `node.invoke` | 调用节点 |
| `node.invoke.result` | 节点调用结果 |
| `node.event` | 节点事件 |
| `node.canvas.capability.refresh` | 刷新节点 canvas capability |
| `device.pair.list` | 设备配对列表 |
| `device.pair.approve` | 批准设备配对 |
| `device.pair.reject` | 拒绝设备配对 |
| `device.pair.remove` | 移除设备配对 |
| `device.token.rotate` | 轮换设备 token |
| `device.token.revoke` | 吊销设备 token |
| `cron.list` | 定时任务列表 |
| `cron.status` | 定时任务状态 |
| `cron.add` | 新增定时任务 |
| `cron.update` | 更新定时任务 |
| `cron.remove` | 移除定时任务 |
| `cron.run` | 手动运行定时任务 |
| `cron.runs` | 定时任务运行记录 |

### System / Presence / Secrets / Voicewake

| 方法 | 说明 |
| --- | --- |
| `gateway.identity.get` | Gateway identity |
| `system-presence` | 系统 presence |
| `system-event` | 系统事件 |
| `last-heartbeat` | 最近 heartbeat |
| `set-heartbeats` | 设置 heartbeat |
| `voicewake.get` | Voice wake 配置 |
| `voicewake.set` | 设置 voice wake |
| `secrets.reload` | 重新加载 secrets |
| `secrets.resolve` | 解析 secret refs |
| `push.test` | Push 测试，已注册但未 advertised |
| `connect` | 首帧连接方法，普通 RPC 调用会被拒绝 |

## 动态插件 / 通道 RPC

Gateway 会把插件注册的方法合并进可用方法列表。

来源：

- `listGatewayMethods()` 会合并 `plugin.gatewayMethods`
- Channel plugin 类型暴露 `gatewayMethods?: string[]`
- 普通插件可通过 `api.registerGatewayMethod(method, handler, opts)` 注册方法

已发现的内置插件方法：

| 方法 | 来源 |
| --- | --- |
| `browser.request` | Browser 插件 |
| `matrix.verify.recoveryKey` | Matrix 插件 |
| `matrix.verify.bootstrap` | Matrix 插件 |
| `matrix.verify.status` | Matrix 插件 |
| `voicecall.initiate` | Voice call 插件 |
| `voicecall.continue` | Voice call 插件 |
| `voicecall.speak` | Voice call 插件 |
| `voicecall.end` | Voice call 插件 |
| `voicecall.status` | Voice call 插件 |
| `voicecall.start` | Voice call 插件 |
| `wiki.status` | Memory wiki 插件 |
| `wiki.importRuns` | Memory wiki 插件 |
| `wiki.importInsights` | Memory wiki 插件 |
| `wiki.palace` | Memory wiki 插件 |
| `wiki.init` | Memory wiki 插件 |
| `wiki.doctor` | Memory wiki 插件 |
| `wiki.compile` | Memory wiki 插件 |
| `wiki.ingest` | Memory wiki 插件 |
| `wiki.lint` | Memory wiki 插件 |
| `wiki.bridge.import` | Memory wiki 插件 |
| `wiki.unsafeLocal.import` | Memory wiki 插件 |
| `wiki.search` | Memory wiki 插件 |
| `wiki.apply` | Memory wiki 插件 |
| `wiki.get` | Memory wiki 插件 |
| `wiki.obsidian.status` | Memory wiki 插件 |
| `wiki.obsidian.search` | Memory wiki 插件 |
| `wiki.obsidian.open` | Memory wiki 插件 |
| `wiki.obsidian.command` | Memory wiki 插件 |
| `wiki.obsidian.daily` | Memory wiki 插件 |

## HTTP 接口

### Probes

| 方法和路径 | 说明 |
| --- | --- |
| `GET|HEAD /health` | live probe |
| `GET|HEAD /healthz` | live probe |
| `GET|HEAD /ready` | ready probe |
| `GET|HEAD /readyz` | ready probe |

### Hooks

`hooksConfig.basePath` 由配置决定。

| 方法和路径 | 说明 |
| --- | --- |
| `POST {basePath}/wake` | 触发 wake hook |
| `POST {basePath}/agent` | 触发 agent hook |
| `POST {basePath}/{mapping}` | 触发配置映射的 hook action |

### OpenAI Compatible

| 方法和路径 | 说明 |
| --- | --- |
| `GET /v1/models` | 模型列表 |
| `GET /v1/models/:modelId` | 模型详情 |
| `POST /v1/chat/completions` | Chat Completions，支持流式 |
| `POST /v1/responses` | OpenResponses，支持流式 |
| `POST /v1/embeddings` | Embeddings |

### Tools / Sessions

| 方法和路径 | 说明 |
| --- | --- |
| `POST /tools/invoke` | 调用工具 |
| `POST /sessions/:sessionKey/kill` | 中止或 kill 会话运行 |
| `GET /sessions/:sessionKey/history` | 会话历史，支持 JSON 和 SSE |

### Control UI

`basePath` 由 Gateway Control UI 配置决定。

| 方法和路径 | 说明 |
| --- | --- |
| `GET|HEAD /` 或 `{basePath}/` | Control UI SPA/static |
| `GET|HEAD {basePath}/__openclaw/control-ui-config.json` | Control UI bootstrap 配置 |
| `GET|HEAD {basePath}/avatar/:agentId` | Agent avatar |
| `GET|HEAD {basePath}/__openclaw__/assistant-media` | Assistant media |

### Canvas / A2UI

| 方法和路径 | 说明 |
| --- | --- |
| `GET|HEAD /__openclaw__/a2ui/...` | A2UI assets |
| `/__openclaw__/canvas...` | Canvas host HTTP |
| `WS /__openclaw__/ws` | Canvas WebSocket |

### MCP Loopback

OpenClaw 还会启动本机 loopback MCP HTTP server。

JSON-RPC 方法：

- `initialize`
- `notifications/initialized`
- `notifications/cancelled`
- `tools/list`
- `tools/call`

### Plugin HTTP Routes

插件可通过 `api.registerHttpRoute({ path, auth, match, handler })` 注册 HTTP 路由。

已发现的内置插件路由：

| 路径 | 说明 |
| --- | --- |
| `/plugins/diffs...` | Diffs 插件视图和资源 |
| `/api/channels/nostr/:accountId/profile` | Nostr profile 读写和导入 |
| Slack webhook 配置路径 | Slack webhook |
| Mattermost slash callback 配置路径 | Mattermost slash command callback |
| Webhooks 插件自定义路径 | Webhooks plugin routes |

## WebSocket Events

事件以 event frame 广播，形如 `{ type: "event", event, payload, seq, stateVersion }`。

| 事件 | 说明 |
| --- | --- |
| `connect.challenge` | 连接挑战 |
| `agent` | Agent runtime 事件 |
| `chat` | Chat 事件 |
| `session.message` | 会话消息 |
| `session.tool` | 会话工具事件 |
| `sessions.changed` | 会话列表或元数据变化 |
| `presence` | Presence 变化 |
| `tick` | Gateway tick |
| `talk.mode` | Talk 模式变化 |
| `shutdown` | Gateway 关闭 |
| `health` | 健康状态 |
| `heartbeat` | Heartbeat |
| `cron` | Cron 事件 |
| `node.pair.requested` | 节点配对请求 |
| `node.pair.resolved` | 节点配对处理结果 |
| `node.invoke.request` | 节点调用请求 |
| `device.pair.requested` | 设备配对请求 |
| `device.pair.resolved` | 设备配对处理结果 |
| `voicewake.changed` | Voice wake 变化 |
| `exec.approval.requested` | 执行审批请求 |
| `exec.approval.resolved` | 执行审批处理结果 |
| `plugin.approval.requested` | 插件审批请求 |
| `plugin.approval.resolved` | 插件审批处理结果 |
| `update.available` | 有可用更新 |

代码中还存在 `chat.side_result` 发射点，但它未出现在 `GATEWAY_EVENTS` advertised 列表中。

## 源码定位

| 领域 | 主要源码 |
| --- | --- |
| 方法列表 | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods-list.ts` |
| RPC 分发 | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods.ts` |
| Config | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\config.ts` |
| Agents | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\agents.ts` |
| Runtime Agent | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\agent.ts` |
| Sessions | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\sessions.ts` |
| Chat | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\chat.ts` |
| Channels | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\channels.ts` |
| Skills | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\skills.ts` |
| Models | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-methods\models.ts` |
| HTTP | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-http.ts` |
| Events | `C:\Users\61588\Documents\OpenClaw\src\gateway\server-broadcast.ts` |
