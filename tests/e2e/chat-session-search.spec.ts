import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

const SESSION_KEY = 'agent:main:session-search';
const SINGLE_MATCH_SESSION_KEY = 'agent:main:session-single-match-search';
const SESSION_LABEL = 'Searchable Session';
const SINGLE_MATCH_SESSION_LABEL = 'Single Match Search';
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

test.describe('Chat session search', () => {
  test('opens with find shortcut, counts matches, navigates results, and closes', async ({ launchElectronApp }) => {
    const historyMessages = [
      {
        id: 'search-user-1',
        role: 'user',
        content: 'Alpha kickoff question',
        timestamp: 1_800_000_000,
      },
      {
        id: 'search-assistant-1',
        role: 'assistant',
        content: 'First needle answer with another needle',
        timestamp: 1_800_000_001,
      },
      {
        id: 'search-user-2',
        role: 'user',
        content: 'Please continue with the rest',
        timestamp: 1_800_000_002,
      },
      {
        id: 'search-assistant-2',
        role: 'assistant',
        content: 'Second needle answer',
        timestamp: 1_800_000_003,
      },
    ];
    const singleMatchMessages = [
      ...Array.from({ length: 8 }, (_, index) => ({
        id: `single-before-${index}`,
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: `Filler message before ${index}`,
        timestamp: 1_800_000_100 + index,
      })),
      {
        id: 'single-match',
        role: 'assistant',
        content: 'Only one unique target appears here',
        timestamp: 1_800_000_200,
      },
      ...Array.from({ length: 18 }, (_, index) => ({
        id: `single-after-${index}`,
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: `Filler message after ${index}`,
        timestamp: 1_800_000_300 + index,
      })),
    ];

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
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
          [hostApiKey('/api/sessions/catalog')]: okJson({
            success: true,
            sessions: [
              {
                key: SESSION_KEY,
                label: SESSION_LABEL,
                updatedAt: Date.now(),
              },
              {
                key: SINGLE_MATCH_SESSION_KEY,
                label: SINGLE_MATCH_SESSION_LABEL,
                updatedAt: Date.now() - 1,
              },
            ],
            previews: {},
          }),
          [hostApiKey('/api/sessions/list')]: okJson({
            success: true,
            sessions: [
              {
                key: SESSION_KEY,
                label: SESSION_LABEL,
                updatedAt: Date.now(),
              },
              {
                key: SINGLE_MATCH_SESSION_KEY,
                label: SINGLE_MATCH_SESSION_LABEL,
                updatedAt: Date.now() - 1,
              },
            ],
          }),
          [hostApiKey('/api/sessions/metadata', 'POST')]: okJson({
            success: true,
            metadata: {},
          }),
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: historyMessages,
          }),
        },
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      const sessionButton = page.getByTestId(`sidebar-session-${SESSION_KEY}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      await expect(page.getByText('First needle answer')).toBeVisible({ timeout: 30_000 });

      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+F' : 'Control+F');
      const searchInput = page.getByTestId('chat-search-input');
      await expect(searchInput).toBeVisible();
      await expect(searchInput).toBeFocused();

      await searchInput.fill('needle');
      await expect(page.getByTestId('chat-search-count')).toHaveText('1/3');
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('First needle answer');
      await expect(page.locator('[data-chat-search-keyword-active="true"]')).toHaveCount(1);
      await expect(page.locator('[data-chat-search-keyword-active="false"]')).toHaveCount(2);

      await searchInput.press('Enter');
      await expect(page.getByTestId('chat-search-count')).toHaveText('2/3');
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('First needle answer');
      await expect(page.locator('[data-chat-search-keyword-active="true"]')).toHaveCount(1);
      await expect(page.locator('[data-chat-search-keyword-active="false"]')).toHaveCount(2);

      await searchInput.press('Enter');
      await expect(page.getByTestId('chat-search-count')).toHaveText('3/3');
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('Second needle answer');

      await page.getByTestId('chat-search-previous').click();
      await expect(page.getByTestId('chat-search-count')).toHaveText('2/3');
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('First needle answer');

      await searchInput.press('Escape');
      await expect(page.getByTestId('chat-search-bar')).toHaveCount(0);

      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+F' : 'Control+F');
      await expect(searchInput).toBeVisible();
      await expect(searchInput).toHaveValue('needle');
      await expect(page.getByTestId('chat-search-count')).toHaveText('2/3');
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('First needle answer');

      await installIpcMocks(app, {
        hostApi: {
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: singleMatchMessages,
          }),
        },
      });
      const singleMatchSessionButton = page.getByTestId(`sidebar-session-${SINGLE_MATCH_SESSION_KEY}`).locator('button').first();
      await expect(singleMatchSessionButton).toBeVisible({ timeout: 20_000 });
      await singleMatchSessionButton.click({ force: true });

      await expect(page.getByText('Filler message after 17')).toBeVisible({ timeout: 30_000 });
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+F' : 'Control+F');
      await expect(searchInput).toBeVisible();
      await searchInput.fill('unique');
      await expect(page.getByTestId('chat-search-count')).toHaveText('1/1');
      await page.getByTestId('chat-search-next').click();
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('Only one unique target appears here');

      await page.getByTestId('chat-scroll-container').evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        element.dispatchEvent(new Event('scroll', { bubbles: true }));
      });
      await expect(page.getByText('Filler message after 17')).toBeVisible({ timeout: 10_000 });
      await page.getByTestId('chat-search-next').click();
      await expect(page.getByTestId('chat-search-count')).toHaveText('1/1');
      await expect(page.getByTestId('chat-search-highlight-current')).toContainText('Only one unique target appears here');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('closes search when the composer receives focus', async ({ launchElectronApp }) => {
    const historyMessages = [
      {
        id: 'dismiss-user-1',
        role: 'user',
        content: 'Find this dismissible query',
        timestamp: 1_800_010_000,
      },
      {
        id: 'dismiss-assistant-1',
        role: 'assistant',
        content: 'Dismissible search result',
        timestamp: 1_800_010_001,
      },
    ];
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: {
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
          [hostApiKey('/api/sessions/catalog')]: okJson({
            success: true,
            sessions: [
              {
                key: SESSION_KEY,
                label: SESSION_LABEL,
                updatedAt: Date.now(),
              },
            ],
            previews: {},
          }),
          [hostApiKey('/api/sessions/list')]: okJson({
            success: true,
            sessions: [
              {
                key: SESSION_KEY,
                label: SESSION_LABEL,
                updatedAt: Date.now(),
              },
            ],
          }),
          [hostApiKey('/api/sessions/metadata', 'POST')]: okJson({
            success: true,
            metadata: {},
          }),
          [hostApiKey('/api/sessions/history', 'POST')]: okJson({
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages: historyMessages,
          }),
        },
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      const sessionButton = page.getByTestId(`sidebar-session-${SESSION_KEY}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });
      await expect(page.getByText('Dismissible search result')).toBeVisible({ timeout: 30_000 });

      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+F' : 'Control+F');
      const searchInput = page.getByTestId('chat-search-input');
      await expect(searchInput).toBeVisible();
      await searchInput.fill('dismissible');
      await expect(page.getByTestId('chat-search-count')).toHaveText('1/2');

      await page.getByTestId('chat-composer').locator('textarea').click();
      await expect(page.getByTestId('chat-search-bar')).toHaveCount(0);
    } finally {
      await closeElectronApp(app);
    }
  });
});
