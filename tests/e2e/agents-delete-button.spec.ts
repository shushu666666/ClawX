import type { Page } from '@playwright/test';
import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

function hostJson(json: unknown) {
  return {
    ok: true,
    data: {
      status: 200,
      ok: true,
      json,
    },
  };
}

async function confirmDeleteDialog(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog').last();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /删除并重启|Delete and Restart|删除|Delete/i }).click();
}

test.describe('Agents delete interaction', () => {
  test('can click the delete action on a non-default role card', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const roleName = `Delete Target ${Date.now()}`;
      await app.evaluate(({ ipcMain }, params) => {
        function asHostJson(json: unknown) {
          return {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json,
            },
          };
        }

        const state = {
          agents: [
            {
              id: 'main',
              name: 'Main',
              isDefault: true,
              modelRef: 'openai/gpt-5',
              modelSource: 'agent',
              workspace: '~/.openclaw/workspace',
              mainSessionKey: 'agent:main:main',
              channelTypes: [],
              skills: [],
              skillsSource: 'none',
            },
            {
              id: 'delete-target',
              name: params.roleName,
              isDefault: false,
              modelRef: 'openai/gpt-5-mini',
              modelSource: 'agent',
              workspace: '~/.openclaw/workspace-delete-target',
              mainSessionKey: 'agent:delete-target:main',
              channelTypes: [],
              skills: [],
              skillsSource: 'none',
            },
          ],
        };

        ipcMain.removeHandler('gateway:status');
        ipcMain.handle('gateway:status', async () => ({ state: 'running', port: 18789 }));

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string }) => {
          const method = request?.method ?? 'GET';
          const path = request?.path ?? '';

          if (method === 'GET' && path === '/api/agents') {
            return asHostJson({
              agents: state.agents,
              defaultAgentId: 'main',
              defaultModelRef: 'openai/gpt-5',
              configuredChannelTypes: [],
              channelOwners: {},
              channelAccountOwners: {},
            });
          }

          if (method === 'DELETE' && path === '/api/agents/delete-target') {
            state.agents = state.agents.filter((agent) => agent.id !== 'delete-target');
            return asHostJson({
              agents: state.agents,
              defaultAgentId: 'main',
              defaultModelRef: 'openai/gpt-5',
              configuredChannelTypes: [],
              channelOwners: {},
              channelAccountOwners: {},
            });
          }

          if (method === 'GET' && path === '/api/gateway/status') {
            return asHostJson({ state: 'running', port: 18789 });
          }
          if (method === 'GET' && path === '/api/channels/accounts') {
            return asHostJson({ success: true, channels: [] });
          }
          if (method === 'GET' && path === '/api/provider-accounts') {
            return asHostJson([]);
          }
          if (method === 'GET' && path === '/api/provider-account-statuses') {
            return asHostJson([]);
          }
          if (method === 'GET' && path === '/api/provider-vendors') {
            return asHostJson([]);
          }
          if (method === 'GET' && path === '/api/provider-accounts/default') {
            return asHostJson({ accountId: null });
          }
          if (method === 'GET' && path === '/api/sessions/catalog') {
            return asHostJson({ success: true, sessions: [], previews: {} });
          }
          if (method === 'POST' && path === '/api/sessions/previews') {
            return asHostJson({ success: true, previews: {} });
          }

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      }, { roleName });

      const page = await getStableWindow(app);
      await page.reload();
      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();

      const card = page.getByTestId('agent-overview-card').filter({ hasText: roleName });
      await expect(card).toHaveCount(1);
      await card.hover();

      const deleteButton = card.getByTestId('agent-delete-button');
      await expect(deleteButton).toBeVisible();
      await deleteButton.click();

      await confirmDeleteDialog(page);

      await expect(page.getByTestId('agent-overview-card').filter({ hasText: roleName })).toHaveCount(0);
    } finally {
      await closeElectronApp(app);
    }
  });

  test('uses the available width inside the agent detail dialog', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789 },
        hostApi: {
          '["/api/agents","GET"]': hostJson({
            agents: [
              {
                id: 'main',
                name: 'Main',
                isDefault: true,
                modelRef: 'openai/gpt-5',
                modelSource: 'agent',
                workspace: '~/.openclaw/workspace',
                mainSessionKey: 'agent:main:main',
                channelTypes: [],
                skills: [],
                skillsSource: 'none',
              },
            ],
            defaultAgentId: 'main',
            defaultModelRef: 'openai/gpt-5',
            configuredChannelTypes: [],
            channelOwners: {},
            channelAccountOwners: {},
          }),
          '["/api/channels/accounts","GET"]': hostJson({ success: true, channels: [] }),
          '["/api/gateway/status","GET"]': hostJson({ state: 'running', port: 18789 }),
          '["/api/provider-accounts","GET"]': hostJson([]),
          '["/api/provider-account-statuses","GET"]': hostJson([]),
          '["/api/provider-vendors","GET"]': hostJson([]),
          '["/api/provider-accounts/default","GET"]': hostJson({ accountId: null }),
          '["/api/skills","GET"]': hostJson([]),
        },
      });

      const page = await getStableWindow(app);
      await page.reload();
      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();

      const card = page.getByTestId('agent-overview-card').filter({ hasText: 'Main' });
      await expect(card).toBeVisible();
      await card.hover();
      await card.getByTestId('agent-open-settings-button').click();

      const detailContent = page.getByTestId('agent-detail-content');
      await expect(detailContent).toBeVisible();
      await expect(async () => {
        const box = await detailContent.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThan(760);
      }).toPass();
    } finally {
      await closeElectronApp(app);
    }
  });

  test('shows assigned disabled skills for removal and hides unassigned disabled skills', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789 },
        hostApi: {
          '["/api/agents","GET"]': hostJson({
            agents: [
              {
                id: 'main',
                name: 'Main',
                isDefault: true,
                modelRef: 'openai/gpt-5',
                modelSource: 'agent',
                workspace: '~/.openclaw/workspace',
                mainSessionKey: 'agent:main:main',
                channelTypes: [],
                skills: ['disabled-assigned'],
                skillsSource: 'agent',
              },
            ],
            defaultAgentId: 'main',
            defaultModelRef: 'openai/gpt-5',
            configuredChannelTypes: [],
            channelOwners: {},
            channelAccountOwners: {},
          }),
          '["/api/channels/accounts","GET"]': hostJson({ success: true, channels: [] }),
          '["/api/gateway/status","GET"]': hostJson({ state: 'running', port: 18789 }),
          '["/api/provider-accounts","GET"]': hostJson([]),
          '["/api/provider-account-statuses","GET"]': hostJson([]),
          '["/api/provider-vendors","GET"]': hostJson([]),
          '["/api/provider-accounts/default","GET"]': hostJson({ accountId: null }),
          '["/api/agents/main/details","PUT"]': hostJson({
            success: true,
            agents: [
              {
                id: 'main',
                name: 'Main',
                isDefault: true,
                modelRef: 'openai/gpt-5',
                modelSource: 'agent',
                workspace: '~/.openclaw/workspace',
                mainSessionKey: 'agent:main:main',
                channelTypes: [],
                skills: [],
                skillsSource: 'agent',
              },
            ],
            defaultAgentId: 'main',
            defaultModelRef: 'openai/gpt-5',
            configuredChannelTypes: [],
            channelOwners: {},
            channelAccountOwners: {},
          }),
          '["/api/skills","GET"]': hostJson([
            {
              id: 'disabled-unassigned',
              name: 'Disabled Unassigned',
              description: 'Unavailable globally',
              enabled: false,
              ready: true,
              version: '1.0.0',
            },
            {
              id: 'disabled-assigned',
              name: 'Disabled Assigned',
              description: 'Historical assignment',
              enabled: false,
              ready: true,
              version: '1.0.0',
            },
            {
              id: 'enabled-skill',
              name: 'Enabled Skill',
              description: 'Available globally',
              enabled: true,
              ready: true,
              version: '1.0.0',
            },
          ]),
        },
      });

      const page = await getStableWindow(app);
      await page.reload();
      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();

      const card = page.getByTestId('agent-overview-card').filter({ hasText: 'Main' });
      await expect(card).toBeVisible();
      await card.hover();
      const settingsButton = card.getByTestId('agent-open-settings-button');
      await expect(settingsButton).toBeVisible();
      await settingsButton.click();

      const dialog = page.getByTestId('agent-detail-dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('Disabled Assigned')).toBeVisible();
      await expect(dialog.getByText('Disabled Unassigned')).toHaveCount(0);

      await dialog.getByRole('button', { name: /移除 Disabled Assigned|Remove Disabled Assigned/ }).click();
      await expect(dialog.getByText('Disabled Assigned')).toHaveCount(0);
      await dialog.getByTestId('agent-detail-save-button').click();
      const impactDialog = page.getByRole('dialog').last();
      await expect(impactDialog).toBeVisible();
      await impactDialog.getByRole('button', { name: /应用更改|Apply Changes/i }).click();
      await expect(dialog.getByTestId('agent-detail-save-button')).toBeDisabled();
    } finally {
      await closeElectronApp(app);
    }
  });

  test('removes deleted role sessions from the sidebar history immediately', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await app.evaluate(({ ipcMain }) => {
        function asHostJson(json: unknown) {
          return {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json,
            },
          };
        }

        const state = {
          agents: [
            {
              id: 'main',
              name: 'Main',
              isDefault: true,
              modelRef: 'openai/gpt-5',
              modelSource: 'agent',
              workspace: '~/.openclaw/workspace',
              mainSessionKey: 'agent:main:main',
              channelTypes: [],
              skills: [],
              skillsSource: 'none',
            },
            {
              id: 'role',
              name: 'Role To Delete',
              isDefault: false,
              modelRef: 'openai/gpt-5-mini',
              modelSource: 'agent',
              workspace: '~/.openclaw/workspace-role',
              mainSessionKey: 'agent:role:main',
              channelTypes: [],
              skills: [],
              skillsSource: 'none',
            },
          ],
          sessions: [
            {
              key: 'agent:role:main',
              label: 'Role Session',
              updatedAt: Date.now(),
            },
            {
              key: 'agent:main:main',
              label: 'Main Session',
              updatedAt: Date.now() - 1000,
            },
          ],
        };

        ipcMain.removeHandler('gateway:status');
        ipcMain.handle('gateway:status', async () => ({ state: 'running', port: 18789 }));

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle(
          'hostapi:fetch',
          async (_event, request: { path?: string; method?: string }) => {
            const method = request?.method ?? 'GET';
            const path = request?.path ?? '';

            if (method === 'GET' && path === '/api/agents') {
              return asHostJson({
                agents: state.agents,
                defaultAgentId: 'main',
                defaultModelRef: 'openai/gpt-5',
                configuredChannelTypes: [],
                channelOwners: {},
                channelAccountOwners: {},
              });
            }

            if (method === 'DELETE' && path === '/api/agents/role') {
              state.agents = state.agents.filter((agent) => agent.id !== 'role');
              state.sessions = state.sessions.filter((session) => !session.key.startsWith('agent:role:'));
              return asHostJson({
                agents: state.agents,
                defaultAgentId: 'main',
                defaultModelRef: 'openai/gpt-5',
                configuredChannelTypes: [],
                channelOwners: {},
                channelAccountOwners: {},
              });
            }

            if (method === 'GET' && path === '/api/sessions/catalog') {
              return asHostJson({
                success: true,
                sessions: state.sessions,
                previews: {},
              });
            }

            if (method === 'POST' && path === '/api/sessions/history') {
              return asHostJson({
                success: true,
                resolved: true,
                messages: [],
                thinkingLevel: null,
              });
            }

            if (method === 'GET' && path === '/api/gateway/status') {
              return asHostJson({ state: 'running', port: 18789 });
            }

            if (method === 'GET' && path === '/api/channels/accounts') {
              return asHostJson({ success: true, channels: [] });
            }

            if (method === 'GET' && path === '/api/provider-accounts') {
              return asHostJson([]);
            }

            if (method === 'GET' && path === '/api/provider-account-statuses') {
              return asHostJson([]);
            }

            if (method === 'GET' && path === '/api/provider-vendors') {
              return asHostJson([]);
            }

            if (method === 'GET' && path === '/api/provider-accounts/default') {
              return asHostJson({ accountId: null });
            }

            return {
              ok: false,
              error: {
                message: `Unexpected hostapi:fetch request: ${method} ${path}`,
              },
            };
          },
        );
      });

      const page = await getStableWindow(app);
      await page.reload();

      await expect(page.getByText('Role Session')).toBeVisible();
      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();

      const card = page.getByTestId('agent-overview-card').filter({ hasText: 'Role To Delete' });
      await expect(card).toHaveCount(1);
      await card.hover();
      await card.getByTestId('agent-delete-button').click();

      await confirmDeleteDialog(page);

      await expect(page.getByTestId('agent-overview-card').filter({ hasText: 'Role To Delete' })).toHaveCount(0);
      await expect(page.getByText('Role Session')).toHaveCount(0);
    } finally {
      await closeElectronApp(app);
    }
  });
});
