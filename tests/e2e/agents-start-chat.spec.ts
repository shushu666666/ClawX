import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  getStableWindow,
  installIpcMocks,
} from './fixtures/electron';

const ACCOUNT_ID = 'agents-start-chat-openai';
const MODEL_REF = 'openai/gpt-5.4';
const TARGET_AGENT_ID = 'support';
const TARGET_AGENT_NAME = 'Support Specialist';
const repoRoot = resolve(process.cwd());
const electronEntry = join(repoRoot, 'dist-electron/main/index.js');

const providerAccount = {
  id: ACCOUNT_ID,
  vendorId: 'openai',
  label: 'OpenAI E2E',
  authMode: 'api_key',
  baseUrl: 'https://api.openai.com/v1',
  apiProtocol: 'openai-completions',
  model: 'gpt-5.4',
  metadata: {
    customModels: ['gpt-5.4'],
    modelProtocols: {
      'gpt-5.4': 'openai-completions',
    },
  },
  enabled: true,
  isDefault: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

async function allocatePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to allocate an ephemeral port')));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolvePort(port);
      });
    });
  });
}

async function launchElectronApp(homeDir: string, userDataDir: string): Promise<ElectronApplication> {
  const hostApiPort = await allocatePort();
  const {
    ELECTRON_RUN_AS_NODE: _electronRunAsNode,
    ...parentEnv
  } = process.env;
  return await electron.launch({
    args: [electronEntry],
    env: {
      ...parentEnv,
      ...(process.platform === 'linux' ? { ELECTRON_DISABLE_SANDBOX: '1' } : {}),
      HOME: homeDir,
      USERPROFILE: homeDir,
      APPDATA: join(homeDir, 'AppData', 'Roaming'),
      LOCALAPPDATA: join(homeDir, 'AppData', 'Local'),
      XDG_CONFIG_HOME: join(homeDir, '.config'),
      CLAWX_E2E: '1',
      CLAWX_E2E_SKIP_SETUP: '1',
      CLAWX_USER_DATA_DIR: userDataDir,
      CLAWX_PORT_CLAWX_HOST_API: String(hostApiPort),
    },
    timeout: 90_000,
  });
}

async function bestEffortRemoveTempDir(targetDir: string): Promise<void> {
  await Promise.race([
    rm(targetDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }),
    new Promise((resolve) => setTimeout(resolve, 3_000)),
  ]).catch(() => {
    // Local Windows shell extensions and IMEs can briefly lock files under the fake HOME.
  });
}

test.describe('Agents start chat entry', () => {
  test('creates a blank role-bound session from the role page and sends with that role', async () => {
    const homeDir = await mkdtemp(join(tmpdir(), 'clawx-e2e-home-'));
    const userDataDir = await mkdtemp(join(tmpdir(), 'clawx-e2e-user-data-'));
    await mkdir(join(homeDir, '.config'), { recursive: true });
    await mkdir(join(homeDir, 'AppData', 'Local'), { recursive: true });
    await mkdir(join(homeDir, 'AppData', 'Roaming'), { recursive: true });
    const app = await launchElectronApp(homeDir, userDataDir);

    try {
      await installIpcMocks(app, {
        gatewayStatus: { state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() },
      });

      await app.evaluate(({ BrowserWindow, ipcMain }, params) => {
        type HostRequest = { path?: string; method?: string; body?: string | null };
        type E2EState = typeof globalThis & {
          __agentsStartChatHostRequests?: Array<{ path: string; method: string; body: string | null }>;
          __agentsStartChatRpcCalls?: Array<{ method: string; params: unknown; timeoutMs: number | null }>;
        };

        const state = globalThis as E2EState;
        state.__agentsStartChatHostRequests = [];
        state.__agentsStartChatRpcCalls = [];
        const okJsonResponse = (json: unknown) => ({
          ok: true,
          data: {
            status: 200,
            ok: true,
            json,
          },
        });

        ipcMain.removeHandler('hostapi:fetch');
        ipcMain.handle('hostapi:fetch', async (_event, request: HostRequest) => {
          const method = request?.method ?? 'GET';
          const path = request?.path ?? '';
          state.__agentsStartChatHostRequests?.push({
            path,
            method,
            body: request?.body ?? null,
          });

          if (method === 'GET' && path === '/api/gateway/status') {
            return okJsonResponse({ state: 'running', port: 18789, pid: 12345, connectedAt: Date.now() });
          }
          if (method === 'GET' && path === '/api/channels/accounts') {
            return okJsonResponse({ success: true, channels: [] });
          }
          if (method === 'GET' && path === '/api/agents') {
            return okJsonResponse({
              success: true,
              agents: [
                {
                  id: 'main',
                  name: 'Main Role',
                  isDefault: true,
                  modelDisplay: 'OpenAI / gpt-5.4',
                  modelRef: params.modelRef,
                  inheritedModel: false,
                  workspace: '',
                  agentDir: '',
                  mainSessionKey: 'agent:main:main',
                  channelTypes: [],
                  skillIds: [],
                  workflowSteps: [],
                  triggerModes: [],
                },
                {
                  id: params.targetAgentId,
                  name: params.targetAgentName,
                  profileType: 'specialist',
                  description: 'Handles customer support conversations.',
                  isDefault: false,
                  modelDisplay: 'OpenAI / gpt-5.4',
                  modelRef: params.modelRef,
                  inheritedModel: false,
                  workspace: '',
                  agentDir: '',
                  mainSessionKey: `agent:${params.targetAgentId}:main`,
                  channelTypes: [],
                  skillIds: [],
                  workflowSteps: [],
                  triggerModes: ['manual'],
                },
              ],
              defaultAgentId: 'main',
              defaultModelRef: params.modelRef,
              configuredChannelTypes: [],
              channelOwners: {},
              channelAccountOwners: {},
            });
          }
          if (method === 'GET' && path === '/api/provider-accounts') {
            return okJsonResponse([params.providerAccount]);
          }
          if (method === 'GET' && path === '/api/provider-account-statuses') {
            return okJsonResponse([
              {
                id: params.providerAccount.id,
                type: 'openai',
                name: params.providerAccount.label,
                model: 'gpt-5.4',
                enabled: true,
                hasKey: true,
                createdAt: params.providerAccount.createdAt,
                updatedAt: params.providerAccount.updatedAt,
              },
            ]);
          }
          if (method === 'GET' && path === '/api/provider-vendors') {
            return okJsonResponse([]);
          }
          if (method === 'GET' && path === '/api/provider-accounts/default') {
            return okJsonResponse({ accountId: params.providerAccount.id });
          }
          if (method === 'GET' && path === '/api/sessions/catalog') {
            return okJsonResponse({ success: true, sessions: [], previews: {} });
          }
          if (method === 'POST' && path === '/api/sessions/previews') {
            return okJsonResponse({ success: true, previews: {} });
          }
          if (method === 'POST' && path === '/api/sessions/history') {
            return okJsonResponse({
              success: true,
              resolved: true,
              messages: [],
              thinkingLevel: null,
            });
          }
          if (method === 'POST' && path === '/api/sessions/model') {
            return okJsonResponse({ success: true });
          }
          if (method === 'POST' && path === '/api/sessions/auto-label') {
            const body = request?.body ? JSON.parse(request.body) as { label?: string } : {};
            return okJsonResponse({ success: true, label: body.label ?? '' });
          }
          if (method === 'PUT' && path === `/api/agents/${params.targetAgentId}/model/runtime`) {
            return okJsonResponse({ success: true });
          }

          return {
            ok: false,
            error: {
              message: `Unexpected hostapi:fetch request: ${method} ${path}`,
            },
          };
        });

        ipcMain.removeHandler('gateway:rpc');
        ipcMain.handle('gateway:rpc', async (_event, method: string, rpcParams: unknown, timeoutMs?: number) => {
          state.__agentsStartChatRpcCalls?.push({
            method,
            params: rpcParams,
            timeoutMs: timeoutMs ?? null,
          });
          if (method === 'sessions.list') {
            return { success: true, result: { sessions: [] } };
          }
          if (method === 'chat.history') {
            return { success: true, result: { messages: [], thinkingLevel: null } };
          }
          if (method === 'chat.send') {
            const sendParams = rpcParams as { sessionKey?: string };
            setTimeout(() => {
              BrowserWindow.getAllWindows().at(-1)?.webContents.send('gateway:chat-message', {
                state: 'final',
                runId: 'agents-start-chat-run',
                sessionKey: sendParams.sessionKey,
                message: {
                  role: 'assistant',
                  content: 'Support role is ready.',
                  timestamp: Date.now() / 1000,
                },
              });
            }, 0);
            return { success: true, result: { runId: 'agents-start-chat-run' } };
          }
          return { success: false, error: `Unexpected gateway RPC: ${method}` };
        });
      }, {
        modelRef: MODEL_REF,
        providerAccount,
        targetAgentId: TARGET_AGENT_ID,
        targetAgentName: TARGET_AGENT_NAME,
      });

      const page = await getStableWindow(app);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.getByTestId('main-layout')).toBeVisible();

      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();

      const card = page.getByTestId('agent-overview-card').filter({ hasText: TARGET_AGENT_NAME });
      await expect(card).toBeVisible();
      await card.hover();
      await expect(card.getByTestId('agent-start-chat-button')).toBeVisible();
      await card.getByTestId('agent-start-chat-button').click();

      const composerShell = page.getByTestId('chat-composer-shell');
      const composer = page.getByTestId('chat-composer');
      await expect(page.getByTestId('chat-welcome-title')).toBeVisible({ timeout: 30_000 });
      await expect(composerShell).toHaveAttribute('data-session-key', new RegExp(`^agent:${TARGET_AGENT_ID}:session-`));
      await expect(composer.getByTestId('chat-agent-picker-button')).toContainText(TARGET_AGENT_NAME);
      await expect(composer.getByTestId('chat-agent-picker-button')).toHaveAttribute('data-current-agent-id', TARGET_AGENT_ID);
      await expect(composer.getByTestId('chat-agent-picker-button')).toHaveAttribute('data-target-agent-id', '');

      await expect(composer.getByTestId('chat-model-switch')).toContainText('OpenAI / gpt-5.4', { timeout: 20_000 });
      await composer.getByRole('textbox').fill('Please verify this support role works.');
      await composer.getByTestId('chat-send-button').click();

      await expect.poll(async () => (
        await app.evaluate(() => {
          const state = globalThis as typeof globalThis & {
            __agentsStartChatRpcCalls?: Array<{ method: string; params: { sessionKey?: string; message?: string } }>;
          };
          return state.__agentsStartChatRpcCalls?.find((call) => call.method === 'chat.send') ?? null;
        })
      )).not.toBeNull();

      const chatSendCall = await app.evaluate(() => {
        const state = globalThis as typeof globalThis & {
          __agentsStartChatRpcCalls?: Array<{ method: string; params: { sessionKey?: string; message?: string } }>;
        };
        return state.__agentsStartChatRpcCalls?.find((call) => call.method === 'chat.send') ?? null;
      });
      expect(chatSendCall?.params.sessionKey).toMatch(new RegExp(`^agent:${TARGET_AGENT_ID}:session-`));
      expect(chatSendCall?.params.message).toContain('Please verify this support role works.');
      await expect(page.getByText('Support role is ready.')).toBeVisible({ timeout: 30_000 });
    } finally {
      const closePromise = app.waitForEvent('close', { timeout: 5_000 }).catch(() => null);
      await app.evaluate(({ app: electronApp }) => {
        electronApp.exit(0);
      }).catch(() => null);
      const closed = await closePromise;
      if (!closed) {
        try {
          app.process().kill();
        } catch {
          // Ignore process kill failures during E2E teardown.
        }
      }
      await bestEffortRemoveTempDir(userDataDir);
      await bestEffortRemoveTempDir(homeDir);
    }
  });
});
