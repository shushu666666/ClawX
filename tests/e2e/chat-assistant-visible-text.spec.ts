import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

const SESSION_KEY = 'agent:main:assistant-visible-text';
const SESSION_LABEL = 'Assistant Visible Text';
const MAIN_SESSION_KEY = 'agent:main:main';
const VISIBLE_LYRICS_REPLY = '哈哈 好吧，我孤陋寡闻了 😂 哪首歌的？';
const LEAKED_ASSISTANT_REASONING_TEXT = [
  'The user said "当然是歌词" (of course it\'s lyrics), referring to the phrase "淋漓尽致为你失眠" that I asked about. They\'re confirming it\'s song lyrics. I should engage casually - maybe ask what song or artist it\'s from.',
  VISIBLE_LYRICS_REPLY,
].join('\n');
const LEAKED_ASSISTANT_NO_REPLY_TEXT =
  'The user just sent a simple "哦哦，可以" (oh, ok, that works). This is an acknowledgment response to my earlier message about the session JSONL file. There\'s no specific action needed. I should just reply briefly acknowledging their response or asking if they need anything else.NO_REPLY';
const SESSION_VIEW_STORAGE_PREFIX = 'clawx:chat-session-view:v2:';
const NO_VISIBLE_ASSISTANT_REPLY_TEXT = '（无可显示回复）';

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

function createHostApiMocks(historyMessages: unknown[]) {
  return {
    [hostApiKey('/api/settings')]: okJson({
      setupComplete: true,
      language: 'zh',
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
  };
}

test.describe('Chat assistant visible text', () => {
  test('hides leaked reasoning preludes from assistant message bodies', async ({ launchElectronApp }) => {
    const historyMessages = [
      {
        id: 'visible-text-user',
        role: 'user',
        content: '当然是歌词',
        timestamp: 1_775_000_000,
      },
      {
        id: 'visible-text-assistant',
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: LEAKED_ASSISTANT_REASONING_TEXT,
          },
        ],
        timestamp: 1_775_000_001,
      },
      {
        id: 'hidden-control-user',
        role: 'user',
        content: '哦哦，可以',
        timestamp: 1_775_000_002,
      },
      {
        id: 'hidden-control-assistant',
        role: 'assistant',
        content: LEAKED_ASSISTANT_NO_REPLY_TEXT,
        timestamp: 1_775_000_003,
      },
    ];

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(historyMessages),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      await page.getByTestId(`sidebar-session-${SESSION_KEY}`).locator('button').first().click({ force: true });

      const assistantContent = page.getByTestId('chat-message-content-assistant').filter({
        hasText: VISIBLE_LYRICS_REPLY,
      });
      await expect(assistantContent).toBeVisible({ timeout: 30_000 });
      await expect(assistantContent).not.toContainText('The user said');
      await expect(assistantContent).not.toContainText('I should engage casually');
      await expect(page.getByText(NO_VISIBLE_ASSISTANT_REPLY_TEXT)).toBeVisible();
      await expect(page.getByText('The user just sent')).toHaveCount(0);
      await expect(page.getByText('NO_REPLY')).toHaveCount(0);
      await expect(page.getByTestId('chat-assistant-message-shell')).toHaveCount(2);
    } finally {
      await closeElectronApp(app);
    }
  });

  test('stops processing when restored running history only contains a hidden NO_REPLY final', async ({ launchElectronApp }) => {
    const userTimestamp = 1_775_000_010;
    const historyMessages = [
      {
        id: 'hidden-no-reply-user',
        role: 'user',
        content: 'ok, that works',
        timestamp: userTimestamp,
      },
      {
        id: 'hidden-no-reply-assistant',
        role: 'assistant',
        content: LEAKED_ASSISTANT_NO_REPLY_TEXT,
        timestamp: userTimestamp + 1,
      },
    ];

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(historyMessages),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      await page.evaluate(({ prefix, sessionKey, lastUserMessageAt }) => {
        window.localStorage.setItem(`${prefix}${sessionKey}`, JSON.stringify({
          savedAt: Date.now(),
          v: 2,
          sessionKey,
          lastUserMessageAt,
          sending: true,
          activeRunId: 'run-hidden-no-reply-final',
          error: null,
          pendingFinal: false,
          thinkingLevel: null,
          sendStage: 'running',
        }));
      }, {
        prefix: SESSION_VIEW_STORAGE_PREFIX,
        sessionKey: SESSION_KEY,
        lastUserMessageAt: userTimestamp * 1000,
      });

      await page.getByTestId(`sidebar-session-${SESSION_KEY}`).locator('button').first().click({ force: true });

      await expect(page.getByText('ok, that works')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(NO_VISIBLE_ASSISTANT_REPLY_TEXT)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('chat-process-activity-stream')).toHaveCount(0, { timeout: 30_000 });
      await expect(page.getByText('The user just sent')).toHaveCount(0);
      await expect(page.getByText('NO_REPLY')).toHaveCount(0);
      await expect(page.getByTestId('chat-assistant-message-shell')).toHaveCount(1);
    } finally {
      await closeElectronApp(app);
    }
  });
});
