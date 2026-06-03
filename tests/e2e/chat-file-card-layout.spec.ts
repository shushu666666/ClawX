import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';

const SESSION_KEY = 'agent:main:file-card-layout';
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

function createHostApiMocks(
  sessionKey: string,
  label: string,
  messages: Array<Record<string, unknown>>,
  thumbnails: Record<string, { preview: string | null; fileSize: number }> = {},
) {
  const sessionRow = {
    key: sessionKey,
    id: `${sessionKey}-id`,
    label,
    updatedAt: Date.now(),
  };

  return {
    [hostApiKey('/api/settings')]: okJson({
      setupComplete: true,
      language: 'zh',
      theme: 'system',
      sidebarCollapsed: false,
      sidebarWidth: 256,
      assistantMessageStyle: 'stream',
      chatProcessDisplayMode: 'all',
      hideInternalRoutineProcesses: true,
      chatFontScale: 100,
    }),
    [hostApiKey('/api/settings/openclaw-generated-output-root')]: okJson({
      value: '',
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
      sessions: [sessionRow],
      previews: {},
    }),
    [hostApiKey('/api/sessions/list')]: okJson({
      success: true,
      sessions: [sessionRow],
    }),
    [hostApiKey('/api/sessions/metadata', 'POST')]: okJson({
      success: true,
      metadata: {},
    }),
    [hostApiKey('/api/sessions/previews', 'POST')]: okJson({
      success: true,
      previews: {},
    }),
    [hostApiKey('/api/sessions/history', 'POST')]: okJson({
      success: true,
      resolved: true,
      thinkingLevel: null,
      messages,
    }),
    [hostApiKey('/api/sessions/auto-label', 'POST')]: okJson({
      success: true,
      label,
    }),
    [hostApiKey('/api/files/thumbnails', 'POST')]: okJson(thumbnails),
  };
}

test.describe('Chat file card layout', () => {
  test('restores OpenClaw MediaPath image attachments from history', async ({ launchElectronApp, homeDir }) => {
    test.setTimeout(120_000);

    const sessionKey = 'agent:main:file-card-openclaw-media-path';
    const mediaPath = join(homeDir, '.openclaw', 'media', 'inbound', 'history-image.png');
    const preview = 'data:image/png;base64,iVBORw0KGgo=';

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(
          sessionKey,
          'OpenClaw MediaPath',
          [
            {
              id: 'user-openclaw-media-path',
              role: 'user',
              content: '这张图片内容是啥',
              MediaPath: mediaPath,
              MediaPaths: [mediaPath],
              MediaType: 'image/png',
              MediaTypes: ['image/png'],
              timestamp: Math.floor(Date.now() / 1000),
            },
          ],
          {
            [mediaPath]: { preview, fileSize: 48_160 },
          },
        ),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 60_000 });
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().at(-1);
        window?.webContents.send('gateway:status-changed', {
          state: 'running',
          port: 18789,
          pid: 12345,
          connectedAt: Date.now(),
        });
      });

      const sessionButton = page.getByTestId(`sidebar-session-${sessionKey}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      const attachmentList = page.getByTestId('chat-user-attachments');
      await expect(attachmentList).toBeVisible({ timeout: 20_000 });
      await expect(attachmentList.getByTestId('chat-file-card')).toHaveCount(1);
      await expect(attachmentList).toContainText('history-image.png');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('restores OpenClaw MediaPath non-image attachments from history', async ({ launchElectronApp, homeDir }) => {
    test.setTimeout(120_000);

    const sessionKey = 'agent:main:file-card-openclaw-media-path-pdf';
    const mediaPath = join(homeDir, '.openclaw', 'media', 'inbound', 'requirements.pdf');

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(
          sessionKey,
          'OpenClaw MediaPath PDF',
          [
            {
              id: 'user-openclaw-media-path-pdf',
              role: 'user',
              content: '帮我看看这个 PDF',
              MediaPath: mediaPath,
              MediaPaths: [mediaPath],
              MediaType: 'application/pdf',
              MediaTypes: ['application/pdf'],
              timestamp: Math.floor(Date.now() / 1000),
            },
          ],
        ),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 60_000 });
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().at(-1);
        window?.webContents.send('gateway:status-changed', {
          state: 'running',
          port: 18789,
          pid: 12345,
          connectedAt: Date.now(),
        });
      });

      const sessionButton = page.getByTestId(`sidebar-session-${sessionKey}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      const attachmentList = page.getByTestId('chat-user-attachments');
      await expect(attachmentList).toBeVisible({ timeout: 20_000 });
      await expect(attachmentList.getByTestId('chat-file-card')).toHaveCount(1);
      await expect(attachmentList).toContainText('requirements.pdf');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('restores assistant MEDIA directive attachments from history', async ({ launchElectronApp, homeDir }) => {
    test.setTimeout(120_000);

    const sessionKey = 'agent:main:file-card-assistant-media-directive';
    const mediaPath = join(homeDir, '.openclaw', 'workspace', '算力市场洞察与趋势研判.pptx');

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(
          sessionKey,
          'Assistant MEDIA directive',
          [
            {
              id: 'assistant-media-directive-pptx',
              role: 'assistant',
              content: [
                '霍总，PPTX 已生成并检查过：',
                '',
                '- 已做校验：PPTX 包结构正常、10 页文本完整、无占位符残留、封面 QuickLook 预览无明显渲染问题',
                '',
                `MEDIA:${mediaPath}`,
              ].join('\n'),
              timestamp: Math.floor(Date.now() / 1000),
            },
          ],
          {
            [mediaPath]: { preview: null, fileSize: 388_867 },
          },
        ),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 60_000 });
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().at(-1);
        window?.webContents.send('gateway:status-changed', {
          state: 'running',
          port: 18789,
          pid: 12345,
          connectedAt: Date.now(),
        });
      });

      const sessionButton = page.getByTestId(`sidebar-session-${sessionKey}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      const attachmentList = page.getByTestId('chat-assistant-attachments');
      await expect(attachmentList).toBeVisible({ timeout: 20_000 });
      await expect(attachmentList.getByTestId('chat-file-card')).toHaveCount(1);
      await expect(attachmentList).toContainText('算力市场洞察与趋势研判.pptx');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('restores every numbered media attachment from history text with spaced paths', async ({ launchElectronApp, homeDir }) => {
    test.setTimeout(120_000);

    const sessionKey = 'agent:main:file-card-multi-history';
    const firstFileName = 'first multi attachment.txt';
    const secondFileName = 'second multi attachment.md';
    const firstPath = join(homeDir, firstFileName);
    const secondPath = join(homeDir, secondFileName);

    await Promise.all([
      writeFile(firstPath, 'first attachment', 'utf8'),
      writeFile(secondPath, '# second attachment\n', 'utf8'),
    ]);

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(
          sessionKey,
          'File Card Layout',
          [
            {
              id: 'user-file-multi-history',
              role: 'user',
              content: [
                `Please review these files.`,
                `[media attached 1/2: ${firstPath} (text/plain) | ${firstPath}]`,
                `[media attached 2/2: ${secondPath} (text/markdown) | ${secondPath}]`,
              ].join('\n'),
              timestamp: Math.floor(Date.now() / 1000),
            },
          ],
        ),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 60_000 });
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().at(-1);
        window?.webContents.send('gateway:status-changed', {
          state: 'running',
          port: 18789,
          pid: 12345,
          connectedAt: Date.now(),
        });
      });

      const sessionButton = page.getByTestId(`sidebar-session-${sessionKey}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      const attachmentList = page.getByTestId('chat-user-attachments');
      await expect(attachmentList).toBeVisible({ timeout: 20_000 });
      await expect(attachmentList.getByTestId('chat-file-card')).toHaveCount(2);
      await expect(attachmentList).toContainText(firstFileName);
      await expect(attachmentList).toContainText(secondFileName);
    } finally {
      await closeElectronApp(app);
    }
  });

  test('collapses a Gateway internal image alias and original upload ref into one user card', async ({ launchElectronApp, homeDir }) => {
    test.setTimeout(120_000);

    const sessionKey = 'agent:main:file-card-image-alias';
    const originalPath = join(homeDir, 'image.png');
    const internalPath = join(homeDir, '.openclaw', 'media', 'inbound', 'image---3bc380e4-09ba-4381-aff6-2a33d22f62b4.png');
    const sharedPreview = 'data:image/png;base64,iVBORw0KGgo=';

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(
          sessionKey,
          'File Card Image Alias',
          [
            {
              id: 'user-file-image-alias',
              role: 'user',
              content: [
                'Process the attached file(s).',
                `[media attached 1/2: ${internalPath} (image/png) | ${internalPath}]`,
                `[media attached 2/2: ${originalPath} (image/png) | ${originalPath}]`,
              ].join('\n'),
              timestamp: Math.floor(Date.now() / 1000),
            },
          ],
          {
            [internalPath]: { preview: sharedPreview, fileSize: 191_283 },
            [originalPath]: { preview: sharedPreview, fileSize: 191_283 },
          },
        ),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 60_000 });
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().at(-1);
        window?.webContents.send('gateway:status-changed', {
          state: 'running',
          port: 18789,
          pid: 12345,
          connectedAt: Date.now(),
        });
      });

      const sessionButton = page.getByTestId(`sidebar-session-${sessionKey}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      const attachmentList = page.getByTestId('chat-user-attachments');
      await expect(attachmentList).toBeVisible({ timeout: 20_000 });
      await expect(attachmentList.getByTestId('chat-file-card')).toHaveCount(1, { timeout: 20_000 });
      await expect(attachmentList).toContainText('image.png');
      await expect(attachmentList).not.toContainText('image---3bc380e4');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('centers short file names without reserving a blank second row', async ({ launchElectronApp, homeDir }) => {
    test.setTimeout(120_000);

    const longCardFileName = 'preview-fixture-with-a-very-long-file-name-that-needs-two-lines-in-chat.md';
    const shortCardFileName = 'brief.md';
    const longPath = join(homeDir, 'long-card.md');
    const shortPath = join(homeDir, shortCardFileName);

    await Promise.all([
      writeFile(longPath, '# Long fixture\n', 'utf8'),
      writeFile(shortPath, '# Brief fixture\n', 'utf8'),
    ]);

    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
        hostApi: createHostApiMocks(
          SESSION_KEY,
          'File Card Layout',
          [
            {
              id: 'assistant-file-layout-intro',
              role: 'assistant',
              content: 'Open this session and verify the attachment card layout.',
              timestamp: Math.floor(Date.now() / 1000) - 10,
            },
            {
              id: 'user-file-layout-request',
              role: 'user',
              content: 'Please check how the file cards align in the session view.',
              timestamp: Math.floor(Date.now() / 1000),
              _attachedFiles: [
                {
                  fileName: longCardFileName,
                  mimeType: 'text/markdown',
                  fileSize: 96,
                  preview: null,
                  filePath: longPath,
                },
                {
                  fileName: shortCardFileName,
                  mimeType: 'text/markdown',
                  fileSize: 96,
                  preview: null,
                  filePath: shortPath,
                },
              ],
            },
          ],
        ),
      });

      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 60_000 });
      await app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().at(-1);
        window?.webContents.send('gateway:status-changed', {
          state: 'running',
          port: 18789,
          pid: 12345,
          connectedAt: Date.now(),
        });
      });

      const sessionButton = page.getByTestId(`sidebar-session-${SESSION_KEY}`).locator('button').first();
      await expect(sessionButton).toBeVisible({ timeout: 20_000 });
      await sessionButton.click({ force: true });

      const attachmentList = page.getByTestId('chat-user-attachments');
      await expect(attachmentList).toBeVisible({ timeout: 20_000 });

      const longCard = attachmentList.getByTestId('chat-file-card').nth(0);
      const shortCard = attachmentList.getByTestId('chat-file-card').nth(1);
      await expect(longCard).toBeVisible({ timeout: 20_000 });
      await expect(shortCard).toBeVisible({ timeout: 20_000 });

      await expect(longCard.getByTestId('chat-file-card-name-second-line')).not.toHaveText('');

      await expect(shortCard.getByTestId('chat-file-card-name')).toHaveAttribute('title', shortCardFileName);
      await expect(shortCard.getByTestId('chat-file-card-name-first-line')).toHaveText(shortCardFileName);
      await expect(shortCard.getByTestId('chat-file-card-name-meta')).toHaveText('96 B');
      await expect(shortCard.locator('[data-testid="chat-file-card-name-second-line"]')).toHaveCount(0);

      const shortBody = shortCard.getByTestId('chat-file-card-body');
      const shortFirstLine = shortCard.getByTestId('chat-file-card-name-first-line');
      const shortMeta = shortCard.getByTestId('chat-file-card-name-meta');
      const shortBodyBox = await shortBody.boundingBox();
      const shortFirstLineBox = await shortFirstLine.boundingBox();
      const shortMetaBox = await shortMeta.boundingBox();

      expect(shortBodyBox).not.toBeNull();
      expect(shortFirstLineBox).not.toBeNull();
      expect(shortMetaBox).not.toBeNull();

      const bodyCenterY = (shortBodyBox?.y ?? 0) + ((shortBodyBox?.height ?? 0) / 2);
      const textCenterY = (shortFirstLineBox?.y ?? 0) + ((shortFirstLineBox?.height ?? 0) / 2);
      const metaCenterY = (shortMetaBox?.y ?? 0) + ((shortMetaBox?.height ?? 0) / 2);

      expect(Math.abs(textCenterY - bodyCenterY)).toBeLessThanOrEqual(4);
      expect(Math.abs(metaCenterY - bodyCenterY)).toBeLessThanOrEqual(4);
    } finally {
      await closeElectronApp(app);
    }
  });
});
