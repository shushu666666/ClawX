import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const parseJsonBodyMock = vi.fn();
const sendJsonMock = vi.fn();
const isGatewayTransitioningMock = vi.fn();
const providerServiceMock = {
  createAccount: vi.fn(),
  getAccount: vi.fn(),
  getDefaultAccountId: vi.fn(),
  setDefaultAccount: vi.fn(),
  updateAccount: vi.fn(),
  deleteAccount: vi.fn(),
  deleteLegacyProviderApiKey: vi.fn(),
  listAccounts: vi.fn(),
};
const syncSavedProviderToRuntimeMock = vi.fn();
const syncDefaultProviderToRuntimeMock = vi.fn();
const syncUpdatedProviderToRuntimeMock = vi.fn();
const syncDeletedProviderToRuntimeMock = vi.fn();
const syncDeletedProviderApiKeyToRuntimeMock = vi.fn();

vi.mock('../../electron/api/route-utils', () => ({
  parseJsonBody: (...args: unknown[]) => parseJsonBodyMock(...args),
  sendJson: (...args: unknown[]) => sendJsonMock(...args),
  isGatewayTransitioning: (...args: unknown[]) => isGatewayTransitioningMock(...args),
}));

vi.mock('../../electron/services/providers/provider-service', () => ({
  getProviderService: () => providerServiceMock,
}));

vi.mock('../../electron/services/providers/provider-runtime-sync', () => ({
  syncSavedProviderToRuntime: (...args: unknown[]) => syncSavedProviderToRuntimeMock(...args),
  syncDefaultProviderToRuntime: (...args: unknown[]) => syncDefaultProviderToRuntimeMock(...args),
  syncUpdatedProviderToRuntime: (...args: unknown[]) => syncUpdatedProviderToRuntimeMock(...args),
  syncDeletedProviderToRuntime: (...args: unknown[]) => syncDeletedProviderToRuntimeMock(...args),
  syncDeletedProviderApiKeyToRuntime: (...args: unknown[]) => syncDeletedProviderApiKeyToRuntimeMock(...args),
  syncProviderApiKeyToRuntime: vi.fn(),
}));

vi.mock('../../electron/services/providers/provider-store', () => ({
  providerAccountToConfig: (account: { id: string; vendorId: string; model: string }) => ({
    id: account.id,
    type: account.vendorId,
    model: account.model,
    enabled: true,
    createdAt: '2026-06-04T00:00:00.000Z',
    updatedAt: '2026-06-04T00:00:00.000Z',
  }),
}));

vi.mock('../../electron/api/audit-utils', () => ({
  emitMutationAudit: vi.fn(),
}));

vi.mock('../../electron/utils/model-reference-repair', () => ({
  repairInvalidModelReferences: vi.fn(),
}));

vi.mock('../../electron/services/providers/provider-validation', () => ({
  testProviderConnection: vi.fn(),
  validateApiKeyWithProvider: vi.fn(),
}));

vi.mock('../../electron/services/providers/provider-model-discovery', () => ({
  discoverProviderModels: vi.fn(),
}));

vi.mock('../../electron/utils/secure-storage', () => ({
  getApiKey: vi.fn(),
}));

vi.mock('../../electron/utils/provider-registry', () => ({
  getProviderConfig: vi.fn(),
}));

vi.mock('../../electron/utils/device-oauth', () => ({
  deviceOAuthManager: {},
}));

vi.mock('../../electron/utils/browser-oauth', () => ({
  browserOAuthManager: {},
}));

import { handleProviderRoutes } from '../../electron/api/routes/providers';

const gatewayContext = {
  gatewayManager: {
    getStatus: () => ({ state: 'starting' }),
  },
};

function makeAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ciyuantong-main',
    vendorId: 'ciyuantong',
    label: '词元通',
    authMode: 'api_key',
    baseUrl: 'https://exchange.szdeepdata.cn/v1',
    apiProtocol: 'openai-completions',
    model: 'qwen-plus',
    enabled: true,
    isDefault: false,
    createdAt: '2026-06-04T00:00:00.000Z',
    updatedAt: '2026-06-04T00:00:00.000Z',
    ...overrides,
  };
}

describe('provider account routes skipGatewayRefresh', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    isGatewayTransitioningMock.mockReturnValue(true);
    providerServiceMock.listAccounts.mockResolvedValue([]);
    providerServiceMock.getDefaultAccountId.mockResolvedValue(null);
  });

  it('creates an account while the gateway is transitioning when skipGatewayRefresh is true', async () => {
    const account = makeAccount();
    parseJsonBodyMock.mockResolvedValueOnce({
      account,
      apiKey: 'sk-test',
      skipGatewayRefresh: true,
    });
    providerServiceMock.createAccount.mockResolvedValueOnce(account);

    const handled = await handleProviderRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-accounts'),
      gatewayContext as never,
    );

    expect(handled).toBe(true);
    expect(providerServiceMock.createAccount).toHaveBeenCalledWith(account, 'sk-test');
    expect(syncSavedProviderToRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: account.id }),
      'sk-test',
      gatewayContext.gatewayManager,
      { skipGatewayRefresh: true },
    );
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, { success: true, account });
  });

  it('updates an account while the gateway is transitioning when skipGatewayRefresh is true', async () => {
    const existing = makeAccount({ model: 'deepseek-chat' });
    const nextAccount = makeAccount({ model: 'qwen-plus' });
    parseJsonBodyMock.mockResolvedValueOnce({
      updates: { model: 'qwen-plus' },
      skipGatewayRefresh: true,
    });
    providerServiceMock.getAccount.mockResolvedValueOnce(existing);
    providerServiceMock.updateAccount.mockResolvedValueOnce(nextAccount);
    providerServiceMock.listAccounts.mockResolvedValueOnce([nextAccount]);

    await handleProviderRoutes(
      { method: 'PUT' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-accounts/ciyuantong-main'),
      gatewayContext as never,
    );

    expect(providerServiceMock.updateAccount).toHaveBeenCalledWith(
      'ciyuantong-main',
      { model: 'qwen-plus' },
      undefined,
    );
    expect(syncUpdatedProviderToRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: nextAccount.id }),
      undefined,
      gatewayContext.gatewayManager,
      expect.objectContaining({ skipGatewayRefresh: true }),
    );
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, { success: true, account: nextAccount });
  });

  it('sets the default account while the gateway is transitioning when skipGatewayRefresh is true', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({
      accountId: 'ciyuantong-main',
      skipGatewayRefresh: true,
    });
    providerServiceMock.getDefaultAccountId.mockResolvedValueOnce(null);

    await handleProviderRoutes(
      { method: 'PUT' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-accounts/default'),
      gatewayContext as never,
    );

    expect(providerServiceMock.setDefaultAccount).toHaveBeenCalledWith('ciyuantong-main');
    expect(syncDefaultProviderToRuntimeMock).toHaveBeenCalledWith(
      'ciyuantong-main',
      gatewayContext.gatewayManager,
      { skipGatewayRefresh: true },
    );
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, { success: true });
  });

  it('deletes an account while the gateway is transitioning when skipGatewayRefresh is in the query', async () => {
    const account = makeAccount();
    providerServiceMock.getAccount.mockResolvedValueOnce(account);

    await handleProviderRoutes(
      { method: 'DELETE' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-accounts/ciyuantong-main?skipGatewayRefresh=1'),
      gatewayContext as never,
    );

    expect(providerServiceMock.deleteAccount).toHaveBeenCalledWith('ciyuantong-main');
    expect(syncDeletedProviderToRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: account.id }),
      'ciyuantong-main',
      gatewayContext.gatewayManager,
      undefined,
      { skipGatewayRefresh: true },
    );
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, { success: true });
  });

  it('still returns 409 for account creation while the gateway is transitioning without skipGatewayRefresh', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({
      account: makeAccount(),
      apiKey: 'sk-test',
    });

    await handleProviderRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-accounts'),
      gatewayContext as never,
    );

    expect(providerServiceMock.createAccount).not.toHaveBeenCalled();
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 409, {
      success: false,
      error: 'Gateway is restarting, please try again later',
    });
  });
});
