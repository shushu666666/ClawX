# Spec: 词元通官方 Provider

## Assumptions

1. `词元通` 是面向用户展示的 Provider 名称，内部 Provider id 可使用稳定英文标识，例如 `ciyuantong`
2. `词元通` 接口完全兼容 OpenAI-compatible API
3. `词元通` 的固定 API Base URL 是 `https://exchange.szdeepdata.cn/v1`
4. 模型列表通过 `GET /v1/models` 获取，认证方式为 `Authorization: Bearer <apiKey>`，返回结构按 OpenAI-compatible `data: [{ id: string, ... }]` 解析
5. 本 spec 只覆盖 ClawX 集成，不修改 `/Users/1k/Documents/Code/tokenhub` 项目

## Objective

在 ClawX 中新增一个内置官方 Provider：`词元通`。用户在设置流程中选择 `词元通` 后，只需要填写 API Key；应用使用固定 Base URL 调用 `GET https://exchange.szdeepdata.cn/v1/models` 获取可用模型，并让用户通过下拉选择模型，避免手动输入模型名导致配置失败。

目标用户是使用词元通服务的 ClawX 用户。成功状态是用户可以在首次设置或 Settings > AI Providers 中添加 `词元通` 账号，选择远端返回的模型，保存为默认 Provider，并通过现有 OpenAI-compatible runtime 正常聊天。

## Tech Stack

- TypeScript strict mode
- React 19 + Vite 7
- Electron main/renderer 双进程架构
- Host API Server 作为 Renderer 后端请求代理
- Provider metadata 位于 `electron/shared/providers/` 与 `src/lib/providers.ts`
- Provider API Key 存储在 OS Keychain，不写入 JSON 文件
- Unit tests 使用 Vitest + jsdom
- E2E tests 使用 Playwright + Electron

## Commands

- Install: `pnpm install`
- Dev: `pnpm dev`
- Typecheck: `pnpm run typecheck`
- Lint: `pnpm run lint`
- Unit test: `pnpm test`
- E2E test: `pnpm run test:e2e`
- Vite build: `pnpm run build:vite`

## Project Structure

- `electron/shared/providers/types.ts` 定义 Provider 类型、内置 Provider 类型和账号模型
- `electron/shared/providers/registry.ts` 定义 Main 侧 Provider 注册表和 runtime backend config
- `src/lib/providers.ts` 定义 Renderer 侧 Provider UI metadata 和模型选择辅助逻辑
- `electron/api/routes/providers.ts` 暴露 Provider Host API 路由，Renderer 不直接请求外部服务
- `electron/services/providers/provider-validation.ts` 负责 OpenAI-compatible key/model 连接校验
- `electron/services/providers/provider-service.ts` 负责 Provider account 创建、更新、去重和默认账号管理
- `electron/services/providers/provider-runtime-sync.ts` 负责把保存后的 Provider 同步到 Gateway/runtime
- `src/pages/Setup/index.tsx` 负责首次设置中的 Provider 选择、API Key 输入、模型选择和保存
- `src/assets/providers/` 存放 Provider 图标资源
- `tests/unit/` 存放 Provider 注册、校验、UI 组件和 API 路由单元测试
- `tests/e2e/` 存放用户可见设置流程回归测试

## Code Style

新增 Provider metadata 应沿用现有注册表对象风格，保持 Main/Renderer 两侧字段一致：

```ts
{
  id: 'ciyuantong',
  name: '词元通',
  icon: '词',
  placeholder: 'sk-...',
  model: 'Multi-Model',
  requiresApiKey: true,
  defaultBaseUrl: 'https://exchange.szdeepdata.cn/v1',
  category: 'official',
  envVar: 'CIYUANTONG_API_KEY',
  supportedAuthModes: ['api_key'],
  defaultAuthMode: 'api_key',
  supportsMultipleAccounts: true,
  providerConfig: {
    baseUrl: 'https://exchange.szdeepdata.cn/v1',
    api: 'openai-completions',
    apiKeyEnv: 'CIYUANTONG_API_KEY',
  },
}
```

Key conventions:

- 不使用裸 `any`；远端模型响应先按 `unknown` 解析并校验 shape
- Renderer 只能通过 `host-api` / `api-client` 调用 Host API，不能直接 `fetch` `exchange.szdeepdata.cn`
- `词元通` 不展示 Base URL 输入框，Base URL 来自内置注册表
- `词元通` 不展示手动 Model ID 输入框作为主路径，必须通过远端模型下拉选择
- i18n 文案同时覆盖 `src/i18n/locales/zh/settings.json` 和 `src/i18n/locales/en/settings.json`

## Functional Requirements

### Provider Registration

- `词元通` 出现在 Provider 选择列表中，归类为官方内置 Provider
- `词元通` 的固定 Base URL 为 `https://exchange.szdeepdata.cn/v1`
- `词元通` 的协议为 `openai-completions`
- `词元通` 支持 API Key 认证，允许多账号
- 保存后的账号包含选中的 `model`，runtime sync 使用该模型生成可用模型配置

### API Key And Model Discovery

- 用户选择 `词元通` 后只输入 API Key，不输入 Base URL
- API Key 存在且用户触发模型加载时，Main/Host API 使用该 Key 请求 `GET https://exchange.szdeepdata.cn/v1/models`
- 请求必须带 `Authorization: Bearer <apiKey>`
- 成功响应中每个 `data[].id` 转换为下拉选项；显示 label 可优先使用 `data[].id`
- 模型列表为空时，UI 显示明确错误或空态，不能允许保存无模型配置
- 模型加载失败时，UI 显示失败提示，并允许用户重试
- API Key 变更后，已加载模型列表和已选模型应失效，避免用旧 Key 的模型保存

### Provider Setup UX

- `词元通` 选中后不展示手动 Model ID 输入框
- 用户必须先输入 API Key，再加载或刷新远端模型列表
- 用户必须从远端模型下拉中选择一个模型后才能保存
- 保存时仍执行现有 provider validation，校验所选模型能用于 OpenAI-compatible probe
- 保存成功后，`词元通` 可设置为默认 Provider

### Existing Provider Behavior

- `custom`、`siliconflow`、`openrouter` 等其他 OpenAI-compatible Provider 保持现有手动/推荐模型输入行为
- 本次不把远端 `/models` 下拉推广到所有 Provider
- 现有 OAuth Provider、Ollama、本地 Provider 行为不变

## Non-Goals

- 不做词元通余额查询
- 不做词元通用量查询
- 不实现词元通专属非 OpenAI-compatible 协议
- 不修改 Tokenhub 服务端项目
- 不允许用户编辑词元通 Base URL
- 不为所有 OpenAI-compatible Provider 引入强制远端模型发现
- 不在 Renderer 直接请求词元通外部接口
- 不把 API Key 明文写入 electron-store、日志、测试快照或配置文件

## Testing Strategy

### Unit Tests

- 更新 Provider registry 测试，覆盖 `ciyuantong` 存在于内置 Provider 类型、官方分类、固定 Base URL、`openai-completions` 协议和 API Key env
- 更新 Renderer provider metadata 测试，覆盖 `词元通` 出现在 UI provider list，且不展示 Base URL 和手动 Model ID 输入框
- 为模型发现 Host API 增加单元测试，mock `fetch` 成功、空列表、401/403、非 JSON、无效 shape 和网络失败
- 更新 provider validation 测试，覆盖 `词元通` 使用固定 Base URL 和所选模型执行 OpenAI-compatible probe

### E2E Tests

- 更新或新增 Settings/Setup Playwright spec，覆盖用户选择 `词元通`、输入 Key、加载模型、选择模型、保存成功
- 覆盖模型加载失败或空列表时保存按钮不可用
- 覆盖其他 OpenAI-compatible Provider 仍保留手动 Model ID 输入，不受 `词元通` 强约束影响

### Manual Verification

- 在无真实 Key 环境下确认 UI 可进入 `词元通` 配置流程，错误态清晰
- 在有真实 Key 环境下确认模型列表可拉取、保存成功、默认 Provider 可切换并能发起聊天

## Boundaries

- Always: 使用现有 Provider account、Host API、Keychain 和 runtime sync 架构
- Always: 对远端模型响应做 shape 校验，只保存非空字符串模型 id
- Always: API Key 只经安全存储和请求 header 使用，不写日志
- Always: 用户可见 UI 变更补充或更新 Playwright E2E spec
- Ask first: 如果需要新增第三方依赖、修改 Gateway 通信协议或改动 Tokenhub 服务端
- Ask first: 如果 `/v1/models` 实际返回结构不符合 OpenAI-compatible shape
- Never: Renderer 直接 `fetch` `https://exchange.szdeepdata.cn/v1`
- Never: 把 `词元通` API Key 明文保存到 JSON、代码、文档示例或测试 fixture
- Never: 为其他 Provider 移除手动模型输入

## Success Criteria

- `词元通` 在 Provider 选择列表中可见，显示名为 `词元通`
- 选择 `词元通` 后，UI 不提供 Base URL 输入
- 选择 `词元通` 后，UI 不提供手动 Model ID 输入作为保存路径
- 用户输入 API Key 后，可以通过 Host API 拉取 `https://exchange.szdeepdata.cn/v1/models`
- 模型下拉只展示远端 `/models` 返回的有效模型 id
- 未选择模型、模型加载失败或模型列表为空时不能保存 `词元通` Provider
- 保存成功的 `词元通` account 包含固定 Base URL、`openai-completions` 协议和用户选择的模型
- Runtime sync 后，Gateway/OpenClaw 可使用所选模型作为默认模型
- 其他 Provider 的模型输入和配置行为没有变化
- `pnpm run typecheck` 通过
- `pnpm test` 中相关单元测试通过
- `pnpm run test:e2e` 中相关设置流程测试通过

## Open Questions

- `词元通` 是否需要专属图标资源，还是先使用文字图标 `词`
- 英文界面中 Provider name 是否仍显示 `词元通`，还是显示 `Ciyuantong`
- `/v1/models` 是否需要额外 query 参数；当前按 OpenAI-compatible 默认无 query 处理
