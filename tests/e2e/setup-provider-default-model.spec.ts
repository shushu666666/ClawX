import { closeElectronApp, completeSetup, expect, getStableWindow, openModelsFromSettings, test } from './fixtures/electron';

const SEEDED_ACCOUNT_ID = 'setup-default-model-siliconflow-e2e';
const SEEDED_FALLBACK_MODEL_ID = 'deepseek-ai/DeepSeek-V3';
const CIYUANTONG_MODEL_ID = 'qwen-plus';

async function seedLegacySetupStyleProvider(page: Parameters<typeof completeSetup>[0]): Promise<void> {
  await page.evaluate(async ({ accountId }) => {
    const now = new Date().toISOString();

    await window.electron.ipcRenderer.invoke('hostapi:fetch', {
      path: '/api/provider-accounts',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account: {
          id: accountId,
          vendorId: 'siliconflow',
          label: 'SiliconFlow (CN)',
          authMode: 'api_key',
          baseUrl: 'https://api.siliconflow.cn/v1',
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
  });
}

test.describe('Setup provider persistence', () => {
  test('configures ciyuantong from remote model discovery', async ({ launchElectronApp }) => {
    const electronApp = await launchElectronApp({ setupStep: 'provider' });

    try {
      const page = await getStableWindow(electronApp);
      await expect(page.getByTestId('setup-page')).toBeVisible();

      await electronApp.evaluate(({ ipcMain }, remoteModelId: string) => {
        const success = (json: unknown, status = 200) => ({
          ok: true,
          data: {
            status,
            ok: status >= 200 && status < 300,
            json,
          },
        });

        const vendor = {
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
          showBaseUrl: false,
          showModelId: false,
        };
        let savedAccount: Record<string, unknown> | null = null;
        let savedApiKey: string | null = null;
        let defaultAccountId: string | null = null;

        ipcMain.removeHandler('app:request');
        ipcMain.handle('app:request', async (_event, request: { module?: string; action?: string }) => {
          if (request?.module === 'provider' && request?.action === 'validateKey') {
            return {
              ok: true,
              data: { valid: true },
            };
          }

          return {
            ok: false,
            error: {
              message: 'APP_REQUEST_UNSUPPORTED:e2e-ciyuantong-provider',
            },
          };
        });

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string; body?: string | null }) => {
          const method = request?.method ?? 'GET';
          const path = decodeURIComponent(request?.path ?? '');
          const parsedBody = typeof request?.body === 'string' && request.body.length > 0
            ? JSON.parse(request.body)
            : undefined;

          if (method === 'GET' && path === '/api/settings') {
            return success({});
          }

          if (method === 'GET' && path === '/api/provider-accounts') {
            return success(savedAccount ? [savedAccount] : []);
          }

          if (method === 'GET' && path === '/api/provider-account-statuses') {
            return success(
              savedAccount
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
                : [],
            );
          }

          if (method === 'GET' && path === '/api/provider-vendors') {
            return success([vendor]);
          }

          if (method === 'GET' && path === '/api/provider-accounts/default') {
            return success({ accountId: defaultAccountId });
          }

          if (method === 'POST' && path === '/api/provider-vendors/ciyuantong/models') {
            return success({
              success: true,
              models: [
                { id: 'deepseek-chat', name: 'deepseek-chat' },
                { id: remoteModelId, name: remoteModelId },
              ],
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

          if (path.startsWith('/api/provider-accounts/') && path.endsWith('/api-key') && method === 'GET') {
            const accountId = path.slice('/api/provider-accounts/'.length, -'/api-key'.length);
            return success({ apiKey: savedAccount?.id === accountId ? savedApiKey : null });
          }

          if (path.startsWith('/api/provider-accounts/') && method === 'GET') {
            const accountId = path.slice('/api/provider-accounts/'.length);
            return success(savedAccount?.id === accountId ? savedAccount : null);
          }

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      }, CIYUANTONG_MODEL_ID);

      await page.getByTestId('setup-provider-trigger').click({ force: true });
      await page.getByTestId('setup-provider-option-ciyuantong').click({ force: true });

      await expect(page.locator('#baseUrl')).toHaveCount(0);
      await expect(page.locator('#modelId')).toHaveCount(0);
      await expect(page.getByTestId('setup-provider-remote-model-section')).toBeVisible();
      await expect(page.getByTestId('setup-provider-remote-model-select')).toHaveCount(0);
      await expect(page.getByTestId('setup-provider-next-button')).toBeDisabled();
      await expect(page.getByTestId('setup-provider-save-button')).not.toBeVisible();

      await page.getByTestId('setup-provider-api-key-input').fill('sk-e2e-placeholder');
      await expect(page.getByTestId('setup-provider-next-button')).toBeEnabled();
      await expect(page.getByTestId('setup-provider-save-button')).not.toBeVisible();
      await page.getByTestId('setup-provider-next-button').click();
      await expect(page.getByTestId('setup-provider-remote-model-select')).toBeEnabled();
      await expect(page.getByTestId('setup-provider-save-button')).toBeVisible();
      await expect(page.getByTestId('setup-provider-save-button')).toBeDisabled();
      await page.getByTestId('setup-provider-remote-model-select').selectOption(CIYUANTONG_MODEL_ID);
      await expect(page.getByTestId('setup-provider-save-button')).toBeEnabled();
      await page.getByTestId('setup-provider-save-button').click();

      await expect(page.getByTestId('setup-provider-saved-model')).toBeVisible();
      await expect(page.getByTestId('setup-provider-saved-model-value')).toHaveText(CIYUANTONG_MODEL_ID);
    } finally {
      await closeElectronApp(electronApp);
    }
  });

  test('keeps manual model input for other OpenAI-compatible setup providers', async ({ launchElectronApp }) => {
    const electronApp = await launchElectronApp({ setupStep: 'provider' });

    try {
      const page = await getStableWindow(electronApp);
      await expect(page.getByTestId('setup-page')).toBeVisible();

      await electronApp.evaluate(({ ipcMain }) => {
        const success = (json: unknown, status = 200) => ({
          ok: true,
          data: {
            status,
            ok: status >= 200 && status < 300,
            json,
          },
        });

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string }) => {
          const method = request?.method ?? 'GET';
          const path = decodeURIComponent(request?.path ?? '');

          if (method === 'GET' && path === '/api/settings') return success({});
          if (method === 'GET' && path === '/api/provider-accounts') return success([]);
          if (method === 'GET' && path === '/api/provider-account-statuses') return success([]);
          if (method === 'GET' && path === '/api/provider-vendors') return success([]);
          if (method === 'GET' && path === '/api/provider-accounts/default') return success({ accountId: null });
          if (path.startsWith('/api/provider-accounts/') && path.endsWith('/api-key') && method === 'GET') {
            return success({ apiKey: null });
          }
          if (path.startsWith('/api/provider-accounts/') && method === 'GET') return success(null);

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      });

      await page.getByTestId('setup-provider-trigger').click({ force: true });
      await page.getByTestId('setup-provider-option-openrouter').click({ force: true });

      await expect(page.getByTestId('setup-provider-remote-model-section')).toHaveCount(0);
      await expect(page.locator('#modelId')).toBeVisible();
    } finally {
      await closeElectronApp(electronApp);
    }
  });

  test('keeps ciyuantong save disabled when remote model discovery returns no models', async ({ launchElectronApp }) => {
    const electronApp = await launchElectronApp({ setupStep: 'provider' });

    try {
      const page = await getStableWindow(electronApp);
      await expect(page.getByTestId('setup-page')).toBeVisible();

      await electronApp.evaluate(({ ipcMain }) => {
        const success = (json: unknown, status = 200) => ({
          ok: true,
          data: {
            status,
            ok: status >= 200 && status < 300,
            json,
          },
        });

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string; body?: string | null }) => {
          const method = request?.method ?? 'GET';
          const path = decodeURIComponent(request?.path ?? '');

          if (method === 'GET' && path === '/api/settings') return success({});
          if (method === 'GET' && path === '/api/provider-accounts') return success([]);
          if (method === 'GET' && path === '/api/provider-account-statuses') return success([]);
          if (method === 'GET' && path === '/api/provider-vendors') return success([]);
          if (method === 'GET' && path === '/api/provider-accounts/default') return success({ accountId: null });
          if (method === 'POST' && path === '/api/provider-vendors/ciyuantong/models') {
            return {
              ok: true,
              data: {
                status: 400,
                ok: false,
                json: { success: false, error: 'Provider returned no available models' },
              },
            };
          }
          if (path.startsWith('/api/provider-accounts/') && path.endsWith('/api-key') && method === 'GET') {
            return success({ apiKey: null });
          }
          if (path.startsWith('/api/provider-accounts/') && method === 'GET') return success(null);

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      });

      await page.getByTestId('setup-provider-trigger').click({ force: true });
      await page.getByTestId('setup-provider-option-ciyuantong').click({ force: true });
      await page.getByTestId('setup-provider-api-key-input').fill('sk-e2e-placeholder');
      await page.getByTestId('setup-provider-next-button').click();

      await expect(page.getByTestId('setup-provider-remote-model-error')).toContainText('Provider returned no available models');
      await expect(page.getByTestId('setup-provider-remote-model-select')).toHaveCount(0);
      await expect(page.getByTestId('setup-provider-save-button')).not.toBeVisible();
    } finally {
      await closeElectronApp(electronApp);
    }
  });

  test('shows the saved default model in setup after saving a provider with a hidden model field', async ({ launchElectronApp }) => {
    const electronApp = await launchElectronApp({ setupStep: 'provider' });

    try {
      const page = await getStableWindow(electronApp);
      await expect(page.getByTestId('setup-page')).toBeVisible();

      await electronApp.evaluate(({ ipcMain }, fallbackModelId: string) => {
        const success = (json: unknown, status = 200) => ({
          ok: true,
          data: {
            status,
            ok: status >= 200 && status < 300,
            json,
          },
        });

        const vendor = {
          id: 'siliconflow',
          name: 'SiliconFlow (CN)',
          type: 'siliconflow',
          icon: '🌊',
          placeholder: 'sk-...',
          model: 'Multi-Model',
          requiresApiKey: true,
          category: 'compatible',
          supportedAuthModes: ['api_key'],
          defaultAuthMode: 'api_key',
          supportsMultipleAccounts: false,
          defaultBaseUrl: 'https://api.siliconflow.cn/v1',
          showModelId: true,
          showModelIdInDevModeOnly: true,
          modelIdPlaceholder: fallbackModelId,
          defaultModelId: fallbackModelId,
        };
        let savedAccount: Record<string, unknown> | null = null;
        let savedApiKey: string | null = null;
        let defaultAccountId: string | null = null;

        ipcMain.removeHandler('app:request');
        ipcMain.handle('app:request', async (_event, request: { module?: string; action?: string }) => {
          if (request?.module === 'provider' && request?.action === 'validateKey') {
            return {
              ok: true,
              data: { valid: true },
            };
          }

          return {
            ok: false,
            error: {
              message: 'APP_REQUEST_UNSUPPORTED:e2e-setup-provider',
            },
          };
        });

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string; body?: string | null }) => {
          const method = request?.method ?? 'GET';
          const path = decodeURIComponent(request?.path ?? '');
          const parsedBody = typeof request?.body === 'string' && request.body.length > 0
            ? JSON.parse(request.body)
            : undefined;

          if (method === 'GET' && path === '/api/settings') {
            return success({});
          }

          if (method === 'GET' && path === '/api/provider-accounts') {
            return success(savedAccount ? [savedAccount] : []);
          }

          if (method === 'GET' && path === '/api/provider-account-statuses') {
            return success(
              savedAccount
                ? [{
                  id: savedAccount.id,
                  type: 'siliconflow',
                  name: savedAccount.label,
                  baseUrl: savedAccount.baseUrl,
                  model: savedAccount.model,
                  enabled: savedAccount.enabled,
                  createdAt: savedAccount.createdAt,
                  updatedAt: savedAccount.updatedAt,
                  hasKey: Boolean(savedApiKey),
                  keyMasked: savedApiKey ? 'sk-***' : null,
                }]
                : [],
            );
          }

          if (method === 'GET' && path === '/api/provider-vendors') {
            return success([vendor]);
          }

          if (method === 'GET' && path === '/api/provider-accounts/default') {
            return success({ accountId: defaultAccountId });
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

          if (path.startsWith('/api/provider-accounts/') && path.endsWith('/api-key') && method === 'GET') {
            const accountId = path.slice('/api/provider-accounts/'.length, -'/api-key'.length);
            return {
              ok: true,
              data: {
                status: 200,
                ok: true,
                json: {
                  apiKey: savedAccount?.id === accountId ? savedApiKey : null,
                },
              },
            };
          }

          if (path.startsWith('/api/provider-accounts/') && method === 'GET') {
            const accountId = path.slice('/api/provider-accounts/'.length);
            return {
              ok: true,
              data: {
                status: 200,
                ok: true,
                json: savedAccount?.id === accountId ? savedAccount : null,
              },
            };
          }

          if (path.startsWith('/api/provider-accounts/') && method === 'PUT') {
            const accountId = path.slice('/api/provider-accounts/'.length);
            if (savedAccount?.id !== accountId) {
              return success({ success: false, error: 'Account not found' });
            }

            savedAccount = {
              ...savedAccount,
              ...(parsedBody?.updates ?? {}),
            };
            if (Object.prototype.hasOwnProperty.call(parsedBody ?? {}, 'apiKey')) {
              savedApiKey = parsedBody?.apiKey ?? null;
            }
            return success({ success: true });
          }

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      }, SEEDED_FALLBACK_MODEL_ID);

      await page.getByTestId('setup-provider-trigger').click({ force: true });
      await page.getByTestId('setup-provider-option-siliconflow').click({ force: true });
      await expect(page.getByTestId('setup-provider-saved-model')).toHaveCount(0);

      await page.getByTestId('setup-provider-api-key-input').fill('sk-e2e-placeholder');
      await expect(page.getByTestId('setup-provider-save-button')).toBeEnabled();
      await page.getByTestId('setup-provider-save-button').click();

      await expect(page.getByTestId('setup-provider-saved-model')).toBeVisible();
      await expect(page.getByTestId('setup-provider-saved-model-value')).toHaveText(SEEDED_FALLBACK_MODEL_ID);
    } finally {
      await closeElectronApp(electronApp);
    }
  });

  test('shows the vendor default model on the Models page for legacy setup records without an explicit model', async ({ page }) => {
    await completeSetup(page);
    await seedLegacySetupStyleProvider(page);

    await openModelsFromSettings(page);
    await expect(page.getByTestId('models-config-row')).toHaveCount(1);
    await expect(page.getByTestId('models-config-row').first()).toContainText(SEEDED_FALLBACK_MODEL_ID);
  });
});
