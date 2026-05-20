import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

const ACTIVE_SESSION_KEY = 'agent:main:global-active';
const ARCHIVED_SESSION_KEY = 'agent:main:global-archived';
const MAIN_SESSION_KEY = 'agent:main:main';

function hostApiKey(path: string, method = 'GET'): string {
  return JSON.stringify([path, method]);
}

function okJson(json: unknown) {
  return {
    ok: true,
    data: {
      status: 200,
      ok: true,
      json,
    },
  };
}

const baseHostApi = {
  [hostApiKey('/api/settings')]: okJson({
    setupComplete: true,
    language: 'en',
    theme: 'system',
    sidebarCollapsed: false,
    sidebarWidth: 256,
    assistantMessageStyle: 'bubble',
    chatProcessDisplayMode: 'all',
    hideInternalRoutineProcesses: true,
    chatFontScale: 100,
  }),
  [hostApiKey('/api/gateway/status')]: okJson({
    state: 'running',
    port: 18789,
    pid: 12345,
    connectedAt: Date.now(),
  }),
  [hostApiKey('/api/agents')]: okJson({
    success: true,
    agents: [
      {
        id: 'main',
        name: 'Main Role',
        default: true,
        mainSessionKey: MAIN_SESSION_KEY,
      },
    ],
  }),
  [hostApiKey('/api/provider-accounts')]: okJson([]),
  [hostApiKey('/api/provider-account-statuses')]: okJson([]),
  [hostApiKey('/api/provider-vendors')]: okJson([]),
  [hostApiKey('/api/provider-accounts/default')]: okJson(null),
  [hostApiKey('/api/sessions/metadata', 'POST')]: okJson({
    success: true,
    metadata: {
      [ARCHIVED_SESSION_KEY]: { archived: true, archivedAt: Date.now() - 1000 },
    },
  }),
};

test.describe('Global session search', () => {
  test('opens with Double Shift and navigates active session results to chat search', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
          ...baseHostApi,
          [hostApiKey('/api/sessions/catalog')]: okJson({
            success: true,
            sessions: [
              { key: ACTIVE_SESSION_KEY, label: 'Active Global', updatedAt: Date.now() },
            ],
            previews: {},
          }),
          [hostApiKey('/api/sessions/list')]: okJson({
            success: true,
            sessions: [
              { key: ACTIVE_SESSION_KEY, label: 'Active Global', updatedAt: Date.now() },
            ],
          }),
          [hostApiKey('/api/sessions/search', 'POST')]: okJson({
            success: true,
            results: [
              {
                sessionKey: ACTIVE_SESSION_KEY,
                sessionLabel: 'Active Global',
                archived: false,
                messageId: 'active-global-message',
                role: 'assistant',
                timestamp: 1_800_000_001,
                snippet: 'Active global needle result',
              },
            ],
          }),
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: [
              {
                id: 'active-global-message',
                role: 'assistant',
                content: 'Active global needle result',
                timestamp: 1_800_000_001,
              },
            ],
          }),
        },
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      await page.keyboard.press('Shift');
      await page.keyboard.press('Shift');
      await expect(page.getByTestId('global-session-search-dialog')).toBeVisible();
      await page.getByTestId('global-session-search-input').fill('global needle');
      await expect(page.getByTestId('global-session-search-result-0')).toContainText('Active global needle result');
      await page.getByTestId('global-session-search-result-0').click();

      await expect(page.getByTestId('chat-search-bar')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('Active global needle result');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('opens archived results in a read-only archive viewer', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
          ...baseHostApi,
          [hostApiKey('/api/sessions/catalog')]: okJson({
            success: true,
            sessions: [],
            previews: {},
          }),
          [hostApiKey('/api/sessions/list')]: okJson({
            success: true,
            sessions: [],
          }),
          [hostApiKey('/api/sessions/archived')]: okJson({
            success: true,
            sessions: [
              { key: ARCHIVED_SESSION_KEY, label: 'Archived Global', archived: true, archivedAt: Date.now() },
            ],
          }),
          [hostApiKey('/api/sessions/search', 'POST')]: okJson({
            success: true,
            results: [
              {
                sessionKey: ARCHIVED_SESSION_KEY,
                sessionLabel: 'Archived Global',
                archived: true,
                messageId: 'archived-global-message',
                role: 'assistant',
                timestamp: 1_800_000_002,
                snippet: 'Archived global needle result',
              },
            ],
          }),
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: [
              {
                id: 'archived-global-message',
                role: 'assistant',
                content: 'Archived global needle result',
                timestamp: 1_800_000_002,
              },
            ],
          }),
        },
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      await page.keyboard.press('Shift');
      await page.keyboard.press('Shift');
      await page.getByTestId('global-session-search-input').fill('archived needle');
      await expect(page.getByTestId('global-session-search-result-0')).toContainText('Archived');
      await page.getByTestId('global-session-search-result-0').click();

      await expect(page.getByTestId('session-archive-viewer')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('session-archive-viewer-highlight-current')).toContainText('Archived global needle result');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('does not open Double Shift search while typing in the composer', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
          ...baseHostApi,
          [hostApiKey('/api/sessions/catalog')]: okJson({
            success: true,
            sessions: [],
            previews: {},
          }),
          [hostApiKey('/api/sessions/list')]: okJson({
            success: true,
            sessions: [],
          }),
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: [],
          }),
        },
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.setAttribute('data-testid', 'global-search-editable-guard-input');
        input.value = 'Draft text in progress';
        document.body.appendChild(input);
        input.focus();
      });
      await expect(page.getByTestId('global-search-editable-guard-input')).toBeFocused();

      await page.keyboard.press('Shift');
      await page.keyboard.press('Shift');
      await expect(page.getByTestId('global-session-search-dialog')).toHaveCount(0);
    } finally {
      await closeElectronApp(app);
    }
  });

  test('opens from the sidebar search entry', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
          ...baseHostApi,
          [hostApiKey('/api/sessions/catalog')]: okJson({
            success: true,
            sessions: [],
            previews: {},
          }),
          [hostApiKey('/api/sessions/list')]: okJson({
            success: true,
            sessions: [],
          }),
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: [],
          }),
        },
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      await page.getByTestId('sidebar-nav-global-search').click();
      await expect(page.getByTestId('global-session-search-dialog')).toBeVisible();
      await expect(page.getByTestId('global-session-search-input')).toBeFocused();
    } finally {
      await closeElectronApp(app);
    }
  });
});
