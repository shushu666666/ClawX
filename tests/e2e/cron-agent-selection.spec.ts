import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

test.describe('Cron task agent selection', () => {
  test('shows agent selection only for internal delivery mode', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible();

      await installIpcMocks(app, {
        hostApi: {
          '["/api/channels/accounts","GET"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: {
                success: true,
                channels: [],
              },
            },
          },
          '["/api/cron/status","GET"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: { enabled: true, jobs: 0, nextWakeAtMs: null, gatewayAvailable: true },
            },
          },
          '["/api/cron/runs?scope=all&limit=50&offset=0&sortDir=desc","GET"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: { entries: [], total: 0, offset: 0, nextOffset: null, hasMore: false, gatewayAvailable: true },
            },
          },
          '["/api/cron/jobs?limit=50&offset=0&includeDisabled=true&enabled=all&sortBy=nextRunAtMs&sortDir=asc","GET"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: { jobs: [], total: 0, offset: 0, nextOffset: null, hasMore: false, gatewayAvailable: true },
            },
          },
          '["/api/agents","GET"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: {
                success: true,
                agents: [
                  {
                    id: 'main',
                    name: 'Main Role',
                    isDefault: true,
                    modelDisplay: 'gpt-5',
                    inheritedModel: true,
                    workspace: '/tmp/main',
                    agentDir: '/tmp/main/agent',
                    mainSessionKey: 'agent:main:main',
                    channelTypes: [],
                    skillIds: [],
                    workflowSteps: [],
                    triggerModes: [],
                  },
                  {
                    id: 'research',
                    name: 'Research Agent',
                    isDefault: false,
                    modelDisplay: 'gpt-5',
                    inheritedModel: false,
                    workspace: '/tmp/research',
                    agentDir: '/tmp/research/agent',
                    mainSessionKey: 'agent:research:main',
                    channelTypes: [],
                    skillIds: [],
                    workflowSteps: [],
                    triggerModes: [],
                  },
                ],
                defaultAgentId: 'main',
                defaultModelRef: 'openai/gpt-5',
                configuredChannelTypes: [],
                channelOwners: {},
                channelAccountOwners: {},
              },
            },
          },
        },
      });

      await page.getByTestId('sidebar-nav-cron').click();
      await expect(page.getByTestId('cron-page')).toBeVisible();

      await page.getByRole('button', { name: /New Task|新建任务/ }).click();
      await expect(page.getByTestId('cron-task-dialog')).toBeVisible();

      await page.getByRole('button', { name: /In .* only|仅在 .* 内/ }).click();
      const agentSelect = page.locator('#cron-agent-select');
      await expect(agentSelect).toBeVisible();
      await expect(agentSelect).toHaveValue('main');
      await expect(page.getByRole('option', { name: 'Research Agent' })).toBeAttached();

      await page.getByRole('button', { name: /External channel|发送到外部通道/ }).click();
      await expect(agentSelect).toBeHidden();
    } finally {
      await closeElectronApp(app);
    }
  });
});
