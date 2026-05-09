# REVIEW.md — Code Review 指南

本文档用于指导 AI Agent 和人工 reviewer 审查本项目代码。Review 应优先发现会导致行为错误、安全风险、架构违规、测试缺口和维护成本上升的问题。

## Review 输出格式

Review 结果必须按严重程度排序，先列问题，再列开放问题，最后给简短总结。

每条问题应包含：

- 严重级别：`P0` / `P1` / `P2` / `P3`
- 文件与行号
- 问题说明
- 影响范围
- 建议修复方向

不要把代码风格偏好当作阻塞问题。没有发现问题时，应明确说明“未发现阻塞问题”，并补充剩余风险或未运行的检查。

## 严重级别

- `P0`：会导致数据泄露、密钥泄露、应用无法启动、核心流程完全不可用，必须阻塞合并
- `P1`：会导致主要功能错误、通信链路破坏、状态不一致、严重回归，必须修复后合并
- `P2`：存在明确缺陷、测试缺口、边界条件遗漏或维护风险，建议合并前修复
- `P3`：可读性、局部结构、命名或非阻塞优化建议

## 架构红线

Reviewer 必须检查以下约束：

- Renderer 进程不得直接调用 `window.electron.ipcRenderer.invoke`，必须使用 `@/lib/api-client` 的 `invokeIpc`
- Renderer 进程不得直接 `fetch` `localhost` 或 `127.0.0.1`，后端请求必须通过 `host-api` / `api-client` 代理
- Renderer 不得直接访问 Gateway，数据流必须保持：Renderer UI -> host-api/api-client -> IPC -> Main -> Host API -> Gateway
- 传输协议 fallback 策略必须由 Main 进程控制，Renderer 不应实现 WS/HTTP/IPC 协议切换逻辑
- Gateway 配置同步方向必须是 Main -> Gateway，不得由 Gateway 反向覆盖 Main 配置

## 安全检查

Reviewer 必须阻塞以下问题：

- Provider API Key、OAuth Token、访问令牌或凭证写入代码、JSON、electron-store、日志或测试快照
- 新增 Provider 未使用 `electron/services/secrets/` 或 OS Keychain 机制保存敏感信息
- 日志输出包含 token、authorization header、cookie、用户密钥或本地隐私路径
- API 路由绕过既有鉴权、token 校验或 CORS 约束

## 测试要求

根据改动范围检查测试是否匹配：

- 修改 `electron/` 逻辑必须补充或更新 `tests/unit/`
- 修改 UI 页面、组件或用户可见行为必须补充或更新 `tests/e2e/`
- 新增 API 路由必须覆盖正常路径和异常路径
- 修改 gateway events、runtime send/receive、delivery 或 fallback，必须运行 `pnpm run comms:replay` 和 `pnpm run comms:compare`
- E2E 运行前需要 `pnpm run build:vite`，可直接使用 `pnpm run test:e2e`

推荐检查命令：

```bash
pnpm run typecheck
pnpm run lint
pnpm test
pnpm run test:e2e
```

## TypeScript 与 React 检查

Reviewer 应重点关注：

- 不使用裸 `any`，确有必要时必须说明原因，并优先考虑 `unknown` 或具体类型
- 未使用变量或参数使用 `_` 前缀
- 不违反 hooks 规则，不条件式调用 hook
- 不把可直接计算的 derived state 放入 `useEffect`
- `useEffect` 中的订阅、定时器、事件监听必须有 cleanup
- 不直接突变 React state、Zustand state 或数组对象
- 动态列表避免使用不稳定的 `key`
- 组件职责过大、状态离使用点过远或 prop drilling 过深时，应提出维护性建议

## 文档与发布检查

Reviewer 应检查：

- 功能、流程、架构或接口变化后，是否需要同步 `README.md` 和 `README.zh-CN.md`
- 发版变更是否按 `CHANGELOG.md` 规范新增版本块
- 不手动编辑自动生成的 `release-notes.md`
- PR 名称与 commit message 是否符合 `<type>: <short summary>`

## PR 卫生

Reviewer 应提醒或阻塞：

- 一个分支只处理一个功能、修复或维护任务
- 不混入无关格式化、清理或重构
- 不提交 `.env`、密钥、本地配置、临时文件或构建产物
- 普通开发分支不直接向 `main` 提 PR
- 默认使用 Squash Merge，除非确需保留细粒度提交历史

## Agent Review Prompt

当 AI Agent 执行 code-review 时，使用以下策略：

1. 先检查架构、安全、通信、测试缺口
2. 再检查 TypeScript、React 状态管理和边界条件
3. 最后检查可维护性、命名和文档同步
4. 只报告有明确影响的问题，避免泛泛建议
5. 每条发现必须给出文件、行号、影响和修复建议
6. 若未发现问题，明确说明未发现阻塞问题，并列出未验证项
