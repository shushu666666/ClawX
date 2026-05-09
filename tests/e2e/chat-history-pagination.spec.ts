import {
  closeElectronApp,
  expect,
  getStableWindow,
  installIpcMocks,
  test,
} from './fixtures/electron';
import type { Locator } from '@playwright/test';

const SESSION_KEY = 'agent:main:pagination-e2e';
const SESSION_LABEL = 'Pagination E2E';
const SECOND_SESSION_KEY = 'agent:main:pagination-e2e-second';
const SECOND_SESSION_LABEL = 'Pagination E2E Second';
const MAIN_SESSION_KEY = 'agent:main:main';

async function scrollTranscriptToTop(scrollContainer: Locator) {
  await scrollContainer.evaluate((element) => {
    element.scrollTop = 0;
    element.dispatchEvent(new Event('scroll', { bubbles: true }));
    element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -800 }));
  });
}

test.describe('Chat history pagination', () => {
  test('loads only one older history page per top-scroll action', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
      });

      await app.evaluate(({ ipcMain }, params) => {
        const okJsonInMain = (json: unknown) => ({
          ok: true,
          data: {
            status: 200,
            ok: true,
            json,
          },
        });
        function buildMessages(prefix: string) {
          return Array.from({ length: 200 }, (_unused, index) => {
            const value = index + 1;
            return {
              id: `${prefix}-${String(value).padStart(3, '0')}`,
              role: value % 2 === 1 ? 'user' : 'assistant',
              content: `${prefix} message ${String(value).padStart(3, '0')} / 200`,
              timestamp: 1_800_000_000 + value,
            };
          });
        }

        const messagesBySession: Record<string, ReturnType<typeof buildMessages>> = {
          [params.sessionKey]: buildMessages('pagination-e2e'),
          [params.secondSessionKey]: buildMessages('pagination-e2e-second'),
        };
        const historyCalls: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }> = [];

        function cursorFor(message: { id: string; timestamp: number }) {
          return `${message.timestamp}:${message.id}`;
        }

        function pageBefore(sessionKey: string, cursor: string | null, limit: number) {
          const allMessages = messagesBySession[sessionKey] ?? messagesBySession[params.sessionKey];
          const endExclusive = cursor
            ? allMessages.findIndex((message) => cursorFor(message) === cursor)
            : allMessages.length;
          const safeEnd = endExclusive >= 0 ? endExclusive : allMessages.length;
          const start = Math.max(0, safeEnd - limit);
          const messages = allMessages.slice(start, safeEnd);
          historyCalls.push({
            sessionKey,
            cursor,
            firstId: messages[0]?.id ?? '',
            lastId: messages.at(-1)?.id ?? '',
          });
          return {
            success: true,
            resolved: true,
            thinkingLevel: null,
            messages,
            cursor: messages[0] ? cursorFor(messages[0]) : null,
            hasMore: start > 0,
          };
        }

        (globalThis as typeof globalThis & { __clawxPaginationHistoryCalls?: typeof historyCalls }).__clawxPaginationHistoryCalls = historyCalls;

        ipcMain.removeHandler('gateway:rpc');
        ipcMain.handle('gateway:rpc', async (_event, method: string) => {
          if (method === 'sessions.list') {
            return {
              success: true,
              result: {
                sessions: [
                  {
                    key: params.sessionKey,
                    label: params.sessionLabel,
                    updatedAt: Date.now(),
                  },
                  {
                    key: params.secondSessionKey,
                    label: params.secondSessionLabel,
                    updatedAt: Date.now() - 1,
                  },
                ],
              },
            };
          }
          throw new Error(`Unexpected gateway RPC: ${method}`);
        });

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: { path?: string; method?: string; body?: string }) => {
          const method = request?.method ?? 'GET';
          const path = request?.path ?? '';

          if (method === 'GET' && path === '/api/settings') {
            return okJsonInMain({
              setupComplete: true,
              language: 'en',
              theme: 'system',
              sidebarCollapsed: false,
              sidebarWidth: 256,
              assistantMessageStyle: 'bubble',
              chatProcessDisplayMode: 'all',
              hideInternalRoutineProcesses: true,
              chatFontScale: 100,
            });
          }
          if (method === 'GET' && path === '/api/gateway/status') {
            return okJsonInMain({ state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() });
          }
          if (method === 'GET' && path === '/api/agents') {
            return okJsonInMain({
              success: true,
              agents: [
                {
                  id: 'main',
                  name: 'Main Role',
                  default: true,
                  mainSessionKey: params.mainSessionKey,
                },
              ],
            });
          }
          if (method === 'GET' && path === '/api/provider-accounts') return okJsonInMain([]);
          if (method === 'GET' && path === '/api/provider-account-statuses') return okJsonInMain([]);
          if (method === 'GET' && path === '/api/provider-vendors') return okJsonInMain([]);
          if (method === 'GET' && path === '/api/provider-accounts/default') return okJsonInMain(null);
          if (method === 'POST' && path === '/api/sessions/metadata') return okJsonInMain({ success: true, metadata: {} });
          if (method === 'POST' && path === '/api/sessions/previews') return okJsonInMain({ success: true, previews: {} });
          if (method === 'POST' && path === '/api/sessions/history') {
            const body = request.body ? JSON.parse(request.body) as { sessionKey?: string; cursor?: string | null; limit?: number } : {};
            return okJsonInMain(pageBefore(
              typeof body.sessionKey === 'string' ? body.sessionKey : params.sessionKey,
              typeof body.cursor === 'string' ? body.cursor : null,
              typeof body.limit === 'number' && Number.isFinite(body.limit) ? body.limit : 30,
            ));
          }

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });
      }, {
        mainSessionKey: MAIN_SESSION_KEY,
        sessionKey: SESSION_KEY,
        sessionLabel: SESSION_LABEL,
        secondSessionKey: SECOND_SESSION_KEY,
        secondSessionLabel: SECOND_SESSION_LABEL,
      });

      const page = await getStableWindow(app);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.getByTestId('main-layout')).toBeVisible({ timeout: 30_000 });

      await page.getByTestId(`sidebar-session-${SESSION_KEY}`).locator('button').first().click({ force: true });
      await expect(page.getByText('pagination-e2e message 200 / 200')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('pagination-e2e message 101 / 200')).toHaveCount(0);

      const firstCalls = await app.evaluate(() => (
        (globalThis as typeof globalThis & {
          __clawxPaginationHistoryCalls?: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }>;
        }).__clawxPaginationHistoryCalls ?? []
      ));
      const firstSessionCalls = firstCalls.filter((call) => call.sessionKey === SESSION_KEY);
      expect(firstSessionCalls.length).toBeGreaterThanOrEqual(1);
      expect(firstSessionCalls.every((call) => call.cursor === null)).toBe(true);
      expect(firstSessionCalls.at(-1)).toMatchObject({
        firstId: 'pagination-e2e-171',
        lastId: 'pagination-e2e-200',
      });

      const scrollContainer = page.getByTestId('chat-scroll-container');
      await scrollTranscriptToTop(scrollContainer);
      await scrollTranscriptToTop(scrollContainer);

      await expect.poll(async () => await app.evaluate((_electron, sessionKey) => (
        (globalThis as typeof globalThis & {
          __clawxPaginationHistoryCalls?: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }>;
        }).__clawxPaginationHistoryCalls?.filter((call) => call.sessionKey === sessionKey && call.cursor !== null).length ?? 0
      ), SESSION_KEY), { timeout: 10_000 }).toBe(1);

      await page.waitForTimeout(500);

      const callsAfterFirstTop = await app.evaluate(() => (
        (globalThis as typeof globalThis & {
          __clawxPaginationHistoryCalls?: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }>;
        }).__clawxPaginationHistoryCalls ?? []
      ));
      const olderPageCalls = callsAfterFirstTop.filter((call) => call.sessionKey === SESSION_KEY && call.cursor !== null);
      expect(olderPageCalls).toHaveLength(1);
      expect(olderPageCalls[0]).toMatchObject({
        firstId: 'pagination-e2e-141',
        lastId: 'pagination-e2e-170',
      });

      await page.waitForTimeout(350);
      await scrollTranscriptToTop(scrollContainer);
      await scrollTranscriptToTop(scrollContainer);

      await expect.poll(async () => await app.evaluate((_electron, sessionKey) => (
        (globalThis as typeof globalThis & {
          __clawxPaginationHistoryCalls?: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }>;
        }).__clawxPaginationHistoryCalls?.filter((call) => call.sessionKey === sessionKey && call.cursor !== null).length ?? 0
      ), SESSION_KEY), { timeout: 10_000 }).toBe(2);

      const callsAfterSecondTop = await app.evaluate(() => (
        (globalThis as typeof globalThis & {
          __clawxPaginationHistoryCalls?: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }>;
        }).__clawxPaginationHistoryCalls ?? []
      ));
      const secondOlderPageCalls = callsAfterSecondTop.filter((call) => call.sessionKey === SESSION_KEY && call.cursor !== null);
      expect(secondOlderPageCalls).toHaveLength(2);
      expect(secondOlderPageCalls[1]).toMatchObject({
        firstId: 'pagination-e2e-111',
        lastId: 'pagination-e2e-140',
      });

      await page.getByTestId(`sidebar-session-${SECOND_SESSION_KEY}`).locator('button').first().click({ force: true });
      await expect(page.getByText('pagination-e2e-second message 200 / 200')).toBeVisible({ timeout: 30_000 });
      await scrollTranscriptToTop(scrollContainer);
      await scrollTranscriptToTop(scrollContainer);

      await expect.poll(async () => await app.evaluate((_electron, sessionKey) => (
        (globalThis as typeof globalThis & {
          __clawxPaginationHistoryCalls?: Array<{ sessionKey: string; cursor: string | null; firstId: string; lastId: string }>;
        }).__clawxPaginationHistoryCalls?.filter((call) => call.sessionKey === sessionKey && call.cursor !== null).length ?? 0
      ), SECOND_SESSION_KEY), { timeout: 10_000 }).toBe(1);
    } finally {
      await closeElectronApp(app);
    }
  });
});
