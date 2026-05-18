import type { ElectronApplication } from '@playwright/test';
import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

async function installSidebarSessionMocks(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('gateway:rpc');
    ipcMain.handle('gateway:rpc', async (_event, method: string) => {
      if (method === 'sessions.list') {
        return {
          success: true,
          result: {
            sessions: [
              {
                key: 'agent:main:main',
                label: 'Main conversation',
                updatedAt: Date.now(),
              },
              {
                key: 'agent:main:cron:daily-report',
                label: 'Cron: Daily report',
                updatedAt: Date.now() - 1000,
              },
            ],
          },
        };
      }

      if (method === 'chat.history') {
        return {
          success: true,
          result: { messages: [] },
        };
      }

      return {
        success: true,
        result: {},
      };
    });
  });
}

test.describe('Sidebar session grouping', () => {
  test('shows regular and cron sessions under separate collapsible sections', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
          '["/api/gateway/status","GET"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: {
                state: 'running',
                port: 18789,
                pid: 12345,
                connectedAt: Date.now(),
              },
            },
          },
          '["/api/sessions/metadata","POST"]': {
            ok: true,
            data: {
              status: 200,
              ok: true,
              json: {
                success: true,
                metadata: {},
              },
            },
          },
        },
      });
      await installSidebarSessionMocks(app);

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible();

      await expect(page.getByTestId('sidebar-session-section-history')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('sidebar-session-section-cron')).toBeVisible();
      await expect(page.getByTestId('sidebar-session-section-toggle-history')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('sidebar-session-section-toggle-cron')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('sidebar-session-agent:main:main')).toBeVisible();
      await expect(page.getByTestId('sidebar-session-agent:main:cron:daily-report')).toHaveCount(0);

      await page.getByTestId('sidebar-session-section-toggle-cron').click();

      await expect(page.getByTestId('sidebar-session-section-toggle-cron')).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('sidebar-session-agent:main:cron:daily-report')).toBeVisible();
    } finally {
      await closeElectronApp(app);
    }
  });
});
