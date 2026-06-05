import { closeElectronApp, completeSetup, expect, getStableWindow, openModelsFromSettings, test } from './fixtures/electron';

const SEEDED_ACCOUNT_ID = 'provider-lifecycle-openai-e2e';
const SEEDED_PROVIDER_LABEL = 'OpenAI Lifecycle E2E';
const SEEDED_MODEL_ID = 'gpt-5.4';
const CIYUANTONG_MODEL_ID = 'qwen-plus';
async function seedConfiguredModel(page: Parameters<typeof completeSetup>[0]): Promise<void> {
  await page.evaluate(async ({ accountId, providerLabel, modelId }) => {
    const now = new Date().toISOString();
    await window.electron.ipcRenderer.invoke('hostapi:fetch', {
      path: '/api/provider-accounts',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account: {
          id: accountId,
          vendorId: 'openai',
          label: providerLabel,
          authMode: 'api_key',
          baseUrl: 'https://api.provider-e2e.invalid/v1',
          apiProtocol: 'openai-completions',
          model: modelId,
          enabled: true,
          isDefault: false,
          createdAt: now,
          updatedAt: now,
        },
        apiKey: 'sk-e2e-placeholder',
      }),
    });

    await window.electron.ipcRenderer.invoke('hostapi:fetch', {
      path: '/api/provider-accounts/default',
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId }),
    });
  }, {
    accountId: SEEDED_ACCOUNT_ID,
    providerLabel: SEEDED_PROVIDER_LABEL,
    modelId: SEEDED_MODEL_ID,
  });
}

test.describe('Models config lifecycle', () => {
  test('uses key-first remote model selection for ciyuantong configs', async ({ launchElectronApp }) => {
    const electronApp = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(electronApp);
      await expect(page.getByTestId('main-layout')).toBeVisible();

      await electronApp.evaluate(({ ipcMain }, remoteModelId: string) => {
        const success = (json: unknown, status = 200) => ({
          ok: true,
          data: {
            status,
            ok: status >= 200 && status < 300,
            json,
          },
        });
        const ciyuantongVendor = {
          id: 'ciyuantong',
          name: '词元通',
          type: 'ciyuantong',
          icon: '词',
          placeholder: 'sk-...',
          model: 'Multi-Model',
          requiresApiKey: true,
          category: 'official',
          supportedAuthModes: ['api_key'],
          defaultAuthMode: 'api_key',
          supportsMultipleAccounts: true,
          defaultBaseUrl: 'https://exchange.szdeepdata.cn/v1',
          defaultModelId: '',
          providerConfig: {
            baseUrl: 'https://exchange.szdeepdata.cn/v1',
            api: 'openai-completions',
          },
        };
        let savedAccount: Record<string, unknown> | null = null;
        let savedApiKey: string | null = null;
        let defaultAccountId: string | null = null;

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string; body?: string | null }) => {
          const method = request?.method ?? 'GET';
          const path = decodeURIComponent(request?.path ?? '');
          const parsedBody = typeof request?.body === 'string' && request.body.length > 0
            ? JSON.parse(request.body)
            : undefined;

          if (method === 'GET' && path === '/api/settings') return success({});
          if (method === 'GET' && path === '/api/agents') {
            return success({
              agents: [],
              defaultAgentId: 'main',
              defaultModelRef: null,
              configuredChannelTypes: [],
              channelOwners: {},
              channelAccountOwners: {},
            });
          }
          if (method === 'GET' && (path === '/api/sessions/catalog' || path === '/api/sessions/list')) {
            return success({ success: true, sessions: [] });
          }
          if (method === 'GET' && path === '/api/provider-vendors') return success([ciyuantongVendor]);
          if (method === 'GET' && path === '/api/provider-accounts') return success(savedAccount ? [savedAccount] : []);
          if (method === 'GET' && path === '/api/provider-account-statuses') {
            return success(savedAccount
              ? [{
                id: savedAccount.id,
                type: 'ciyuantong',
                name: savedAccount.label,
                baseUrl: savedAccount.baseUrl,
                model: savedAccount.model,
                enabled: savedAccount.enabled,
                createdAt: savedAccount.createdAt,
                updatedAt: savedAccount.updatedAt,
                hasKey: Boolean(savedApiKey),
                keyMasked: savedApiKey ? 'sk-***' : null,
              }]
              : []);
          }
          if (method === 'GET' && path === '/api/provider-accounts/default') return success({ accountId: defaultAccountId });
          if (method === 'POST' && path === '/api/provider-vendors/ciyuantong/models') {
            return success({
              success: true,
              models: [
                { id: 'deepseek-chat', name: 'deepseek-chat' },
                { id: remoteModelId, name: remoteModelId },
              ],
            });
          }
          if (method === 'POST' && path === '/api/provider-drafts/test') {
            return success({
              valid: true,
              model: parsedBody?.model,
              output: 'ok',
              latencyMs: 18,
            });
          }
          if (method === 'POST' && path === '/api/provider-accounts') {
            savedAccount = parsedBody?.account ?? null;
            savedApiKey = parsedBody?.apiKey ?? null;
            return success({ success: true });
          }
          if (method === 'PUT' && path === '/api/provider-accounts/default') {
            defaultAccountId = parsedBody?.accountId ?? null;
            return success({ success: true });
          }

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      }, CIYUANTONG_MODEL_ID);

      await openModelsFromSettings(page);
      await page.getByTestId('models-config-add-button').click();
      await expect(page.getByTestId('models-config-sheet')).toBeVisible();
      await page.getByTestId('models-config-sheet-vendor-select').selectOption('ciyuantong');

      await expect(page.getByTestId('models-config-sheet-api-key-input')).toBeVisible();
      await expect(page.getByTestId('models-config-sheet-label-input')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-model-input')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-protocol-select')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-base-url-input')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-remote-model-section')).toBeVisible();
      await expect(page.getByTestId('models-config-sheet-remote-model-select')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-test-button')).toHaveCount(0);
      await expect(page.getByTestId('models-config-apply-button')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-footer-next-button')).toBeDisabled();

      await page.getByTestId('models-config-sheet-api-key-input').fill('sk-e2e-placeholder');
      await expect(page.getByTestId('models-config-sheet-footer-next-button')).toBeEnabled();
      await page.getByTestId('models-config-sheet-footer-next-button').click();

      await expect(page.getByTestId('models-config-sheet-label-input')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-api-key-input')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-remote-model-select')).toBeEnabled();
      await expect(page.getByTestId('models-config-sheet-test-button')).toBeDisabled();
      await expect(page.getByTestId('models-config-apply-button')).toHaveCount(0);

      await page.getByTestId('models-config-sheet-remote-model-select').selectOption(CIYUANTONG_MODEL_ID);
      await expect(page.getByTestId('models-config-sheet-test-button')).toBeEnabled();
      await page.getByTestId('models-config-sheet-test-button').click();
      await expect(page.getByTestId('models-config-sheet-remote-review')).toBeVisible();
      await expect(page.getByTestId('models-config-sheet-remote-review')).toContainText(CIYUANTONG_MODEL_ID);
      await expect(page.getByTestId('models-config-sheet-remote-model-select')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-api-key-input')).toHaveCount(0);
      await expect(page.getByTestId('models-config-sheet-test-button')).toHaveCount(0);
      await expect(page.getByTestId('models-config-apply-button')).toBeEnabled();
      await page.getByTestId('models-config-apply-button').click();

      await expect(page.getByTestId('models-config-row')).toHaveCount(1);
      await expect(page.getByTestId('models-config-row').first()).toContainText(CIYUANTONG_MODEL_ID);
    } finally {
      await closeElectronApp(electronApp);
    }
  });

  test('shows a seeded config row with the current actions and default badge', async ({ page }) => {
    await completeSetup(page);
    await seedConfiguredModel(page);

    await openModelsFromSettings(page);
    await expect(page.getByTestId('models-config-panel')).toBeVisible();
    await expect(page.getByTestId('models-config-row')).toHaveCount(1);

    const row = page.getByTestId('models-config-row').first();
    await expect(row).toContainText(SEEDED_PROVIDER_LABEL);
    await expect(row).toContainText(SEEDED_MODEL_ID);
    await expect(row.getByText('全局默认')).toBeVisible();
    await expect(page.getByTestId(`models-config-test-${SEEDED_ACCOUNT_ID}:${SEEDED_MODEL_ID}`)).toBeVisible();
    await expect(page.getByTestId(`models-config-edit-${SEEDED_ACCOUNT_ID}:${SEEDED_MODEL_ID}`)).toBeVisible();
    await expect(page.getByTestId(`models-config-delete-${SEEDED_ACCOUNT_ID}:${SEEDED_MODEL_ID}`)).toBeVisible();
  });

  test('deletes a saved config and keeps the workspace empty after relaunch', async ({ electronApp, launchElectronApp, page }) => {
    await completeSetup(page);
    await seedConfiguredModel(page);

    await openModelsFromSettings(page);
    await expect(page.getByTestId('models-config-row')).toHaveCount(1);

    await page.getByTestId(`models-config-delete-${SEEDED_ACCOUNT_ID}:${SEEDED_MODEL_ID}`).click({ force: true });
    const confirmDialog = page.getByTestId('gateway-impact-confirm-dialog');
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: /Apply and Restart|应用并重启/ }).click();
    await expect(page.getByTestId('models-config-row')).toHaveCount(0);
    await expect(page.getByTestId('models-config-empty-state')).toBeVisible();

    await closeElectronApp(electronApp);

    const relaunchedApp = await launchElectronApp({ skipSetup: true });
    try {
      const relaunchedPage = await getStableWindow(relaunchedApp);
      await expect(relaunchedPage.getByTestId('main-layout')).toBeVisible();

      await openModelsFromSettings(relaunchedPage);
      await expect(relaunchedPage.getByTestId('models-config-row')).toHaveCount(0);
      await expect(relaunchedPage.getByTestId('models-config-empty-state')).toBeVisible();
      await expect(relaunchedPage.getByText(SEEDED_PROVIDER_LABEL)).toHaveCount(0);
    } finally {
      await closeElectronApp(relaunchedApp);
    }
  });

  test('keeps the saved config visible when delete confirmation is cancelled', async ({ page }) => {
    await completeSetup(page);
    await seedConfiguredModel(page);

    await openModelsFromSettings(page);
    await expect(page.getByTestId('models-config-row')).toHaveCount(1);

    await page.getByTestId(`models-config-delete-${SEEDED_ACCOUNT_ID}:${SEEDED_MODEL_ID}`).click({ force: true });
    const confirmDialog = page.getByTestId('gateway-impact-confirm-dialog');
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: /Cancel|取消/ }).click();

    await expect(page.getByTestId('gateway-impact-confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('models-config-row')).toHaveCount(1);
    await expect(page.getByText(SEEDED_PROVIDER_LABEL)).toBeVisible();
  });
});
