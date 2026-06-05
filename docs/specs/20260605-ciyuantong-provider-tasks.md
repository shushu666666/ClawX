# Implementation Plan: 词元通官方 Provider

## Overview

基于 [20260605-ciyuantong-provider.md](./20260605-ciyuantong-provider.md)，本次实现新增内置官方 Provider `词元通`，固定 OpenAI-compatible Base URL，并为该 Provider 单独提供远端 `/models` 拉取与下拉选择流程。实现顺序从 Provider 注册开始，再补 Host API 模型发现，最后接入设置 UI、保存校验和 E2E 回归。

## Architecture Decisions

- `词元通` 使用稳定内部 id `ciyuantong`，用户可见名称为 `词元通`
- 远端模型发现必须走 Main/Host API，Renderer 不直接请求 `https://exchange.szdeepdata.cn/v1`
- 模型发现能力先做 Provider-specific，仅对 `ciyuantong` 强制使用，不泛化到所有 OpenAI-compatible Provider
- `词元通` 复用现有 `openai-completions` validation 和 runtime sync，不新增 Gateway 协议
- API Key 只作为请求 header 和 Keychain secret 使用，测试不得把真实 Key 写入 fixture

## Dependency Graph

```text
Provider type + registry metadata
    │
    ├── Renderer provider metadata
    │       │
    │       └── Setup/Settings provider selector
    │
    ├── Host API model discovery endpoint
    │       │
    │       └── Renderer model discovery client
    │               │
    │               └── 词元通 model dropdown UI
    │
    └── Existing validation/runtime sync
            │
            └── Save selected model as provider account model
```

## Task List

### Task 1: Register `词元通` as a Built-in Provider

**Description:** Add `ciyuantong` to shared Provider types and both Main/Renderer provider registries so it appears as an official built-in Provider with fixed Base URL and OpenAI-compatible protocol.

**Acceptance criteria:**

- [ ] `ciyuantong` is included in `PROVIDER_TYPES` and `BUILTIN_PROVIDER_TYPES`
- [ ] Main registry defines `name: '词元通'`, `category: 'official'`, `baseUrl: 'https://exchange.szdeepdata.cn/v1'`, and `api: 'openai-completions'`
- [ ] Renderer provider list shows `词元通` and does not mark it as hidden
- [ ] `ciyuantong` does not expose a Base URL field by default

**Verification:**

- [ ] Unit tests: `pnpm test -- tests/unit/providers.test.ts tests/unit/provider-store-init.test.ts`
- [ ] Typecheck: `pnpm run typecheck`

**Dependencies:** None

**Files likely touched:**

- `electron/shared/providers/types.ts`
- `electron/shared/providers/registry.ts`
- `src/lib/providers.ts`
- `tests/unit/providers.test.ts`
- `tests/unit/provider-store-init.test.ts`

**Estimated scope:** M

### Task 2: Add Host API Model Discovery for `词元通`

**Description:** Add a Host API route and parser that calls `GET https://exchange.szdeepdata.cn/v1/models` with `Authorization: Bearer <apiKey>`, normalizes valid `data[].id` entries, and returns safe model options to the Renderer.

**Acceptance criteria:**

- [ ] Renderer can request model discovery through Host API, not direct external fetch
- [ ] The endpoint rejects unsupported Provider ids or missing API Key
- [ ] The endpoint parses OpenAI-compatible `data[].id` into `{ id, name }` model options
- [ ] Empty model lists, non-JSON responses, invalid shapes, 401/403, and network failures return actionable errors
- [ ] No API Key value is logged or included in error responses

**Verification:**

- [ ] Unit tests: `pnpm test -- tests/unit/host-api.test.ts`
- [ ] Targeted route test includes mocked success, empty list, auth failure, invalid JSON, invalid shape, and network failure

**Dependencies:** Task 1

**Files likely touched:**

- `electron/api/routes/providers.ts`
- `electron/services/providers/provider-validation.ts` or a new small provider model discovery helper
- `tests/unit/host-api.test.ts`

**Estimated scope:** M

### Task 3: Add Renderer Model Discovery Contract and State Helpers

**Description:** Add typed Renderer-facing helper logic for requesting `词元通` model options through Host API and for deciding when a Provider requires remote model selection.

**Acceptance criteria:**

- [ ] A helper identifies only `ciyuantong` as requiring remote model selection
- [ ] Renderer code has a typed response shape for remote model options
- [ ] API Key changes can clear stale remote model state before saving
- [ ] Existing providers still use current recommended/custom model behavior

**Verification:**

- [ ] Unit tests: `pnpm test -- tests/unit/provider-config-panel.test.tsx tests/unit/providers.test.ts`
- [ ] Typecheck: `pnpm run typecheck`

**Dependencies:** Task 2

**Files likely touched:**

- `src/lib/providers.ts`
- `src/lib/host-api.ts` or local Setup helper code
- `tests/unit/providers.test.ts`
- `tests/unit/provider-config-panel.test.tsx`

**Estimated scope:** S-M

### Task 4: Implement `词元通` Setup/Settings Model Dropdown UX

**Description:** Update the Provider configuration UI so selecting `词元通` shows API Key input plus a remote model loading/refresh control and model dropdown, while hiding manual Model ID input and preventing save until a remote model is selected.

**Acceptance criteria:**

- [ ] Selecting `词元通` shows no Base URL input
- [ ] Selecting `词元通` shows no manual Model ID input
- [ ] User can load/refresh remote models after entering API Key
- [ ] Loading, success, empty, and error states are visible and localized
- [ ] Save is disabled until API Key is present and one remote model is selected
- [ ] Changing API Key clears loaded models and selected model

**Verification:**

- [ ] Unit tests: `pnpm test -- tests/unit/provider-config-panel.test.tsx`
- [ ] Manual check in dev server: `pnpm dev`
- [ ] Browser/UI check confirms no overlapping or clipped text in the provider form

**Dependencies:** Task 3

**Files likely touched:**

- `src/pages/Setup/index.tsx`
- `src/i18n/locales/zh/settings.json`
- `src/i18n/locales/en/settings.json`
- `tests/unit/provider-config-panel.test.tsx`

**Estimated scope:** M

### Task 5: Save, Validate, and Sync the Selected `词元通` Model

**Description:** Ensure the selected remote model is passed into existing key validation, saved as the account model, and synchronized to runtime as an OpenAI-compatible configured model.

**Acceptance criteria:**

- [ ] `provider:validateKey` or draft validation receives the selected `ciyuantong` model
- [ ] Saved `ProviderAccount` includes `vendorId: 'ciyuantong'`, selected `model`, and fixed Base URL behavior
- [ ] Account creation/update still stores API Key through the existing secure path
- [ ] Runtime sync emits the selected model as the configured model for the provider
- [ ] Duplicate model checks still behave consistently for `ciyuantong`

**Verification:**

- [ ] Unit tests: `pnpm test -- tests/unit/provider-validation.test.ts tests/unit/provider-runtime-sync.test.ts tests/unit/provider-service-stale-cleanup.test.ts`
- [ ] Typecheck: `pnpm run typecheck`

**Dependencies:** Task 4

**Files likely touched:**

- `src/pages/Setup/index.tsx`
- `electron/services/providers/provider-validation.ts`
- `electron/services/providers/provider-runtime-sync.ts`
- `tests/unit/provider-validation.test.ts`
- `tests/unit/provider-runtime-sync.test.ts`

**Estimated scope:** M

### Task 6: Cover the User Flow with E2E Tests

**Description:** Add or update Playwright tests for the visible Provider setup flow: selecting `词元通`, loading mocked remote models, selecting a model, saving, and confirming other providers keep manual model input behavior.

**Acceptance criteria:**

- [ ] E2E test covers successful `词元通` configuration with mocked model discovery
- [ ] E2E test covers model discovery failure or empty list keeping save unavailable
- [ ] E2E test confirms another OpenAI-compatible Provider still shows its current manual/recommended model input behavior
- [ ] Tests mock Host API responses and do not require a real `词元通` API Key

**Verification:**

- [ ] E2E: `pnpm run test:e2e -- tests/e2e/provider-lifecycle.spec.ts`
- [ ] If the existing lifecycle spec is not the right home, run the newly added spec directly with `pnpm run test:e2e -- tests/e2e/<new-spec>.spec.ts`

**Dependencies:** Task 5

**Files likely touched:**

- `tests/e2e/provider-lifecycle.spec.ts` or a new `tests/e2e/ciyuantong-provider.spec.ts`
- Shared E2E mock helper if the chosen spec already uses one

**Estimated scope:** S-M

### Task 7: Final Regression and Documentation Check

**Description:** Run the full required verification set for this feature and check whether README documentation needs a small Provider setup update.

**Acceptance criteria:**

- [ ] Typecheck passes
- [ ] Relevant unit tests pass
- [ ] Relevant E2E tests pass
- [ ] `README.md` and `README.zh-CN.md` are reviewed for necessary Provider setup updates
- [ ] No unrelated existing worktree changes are modified or reverted

**Verification:**

- [ ] `pnpm run typecheck`
- [ ] `pnpm test`
- [ ] `pnpm run test:e2e`
- [ ] `git status --short` only shows intended files plus any pre-existing unrelated changes

**Dependencies:** Task 6

**Files likely touched:**

- `README.md` if behavior docs need updating
- `README.zh-CN.md` if behavior docs need updating
- No code files unless regression reveals an issue

**Estimated scope:** S

## Checkpoints

### Checkpoint: Foundation Complete After Tasks 1-2

- [ ] `ciyuantong` exists in shared and renderer metadata
- [ ] Host API can return remote model options from mocked OpenAI-compatible `/models`
- [ ] `pnpm run typecheck` passes
- [ ] Targeted Provider/Host API unit tests pass

### Checkpoint: UI Flow Complete After Tasks 3-5

- [ ] `词元通` setup flow requires Key plus remote model dropdown
- [ ] Manual model input remains available for other applicable providers
- [ ] Save/validation/runtime sync uses the selected model
- [ ] Targeted UI, validation, service, and runtime sync tests pass

### Checkpoint: Ready for Review After Tasks 6-7

- [ ] E2E covers success and failure/empty remote model states
- [ ] Full relevant verification has run
- [ ] README sync decision is documented by either updating docs or noting no update needed

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| `/v1/models` response differs from OpenAI-compatible `data[].id` | Medium | Keep parser strict and fail with clear error; ask before supporting custom shape |
| Setup UI and Models configuration panel diverge | Medium | Add helper for `ciyuantong` remote model requirement and cover at least one settings flow with tests |
| API Key leaks through logs or test fixtures | High | Never interpolate Key into error messages; use fake test keys only |
| Provider runtime already assumes static model ids | Medium | Reuse saved `account.model`; add runtime sync test for selected remote model |
| E2E route mocking misses the Host API endpoint | Medium | Mock model discovery at Host API boundary, not external network boundary |

## Parallelization Opportunities

- Task 1 and test expectation drafting for Task 2 can be prepared in parallel after agreeing on `ciyuantong` id
- Task 6 E2E skeleton can be drafted while Task 4 UI is in progress, but assertions should be finalized after UI test ids are stable
- Task 7 documentation check can happen independently after Task 1 confirms the final display name

## Open Questions

- Should English UI display the Provider as `词元通` or `Ciyuantong`
- Should we add a dedicated SVG logo under `src/assets/providers/`, or use the text icon `词` for the first release
- Should model discovery be triggered automatically after a valid-looking Key is entered, or only by an explicit Load/Refresh button
