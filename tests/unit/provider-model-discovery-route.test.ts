import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const parseJsonBodyMock = vi.fn();
const sendJsonMock = vi.fn();
const discoverProviderModelsMock = vi.fn();

vi.mock('../../electron/api/route-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../electron/api/route-utils')>();
  return {
    ...actual,
    parseJsonBody: (...args: unknown[]) => parseJsonBodyMock(...args),
    sendJson: (...args: unknown[]) => sendJsonMock(...args),
  };
});

vi.mock('../../electron/services/providers/provider-service', () => ({
  getProviderService: () => ({}),
}));

vi.mock('../../electron/services/providers/provider-model-discovery', () => ({
  discoverProviderModels: (...args: unknown[]) => discoverProviderModelsMock(...args),
}));

import { handleProviderRoutes } from '../../electron/api/routes/providers';

describe('provider model discovery route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns discovered ciyuantong models through the Host API route', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({ apiKey: 'sk-test-key' });
    discoverProviderModelsMock.mockResolvedValueOnce({
      models: [{ id: 'deepseek-chat', name: 'deepseek-chat' }],
    });

    const handled = await handleProviderRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-vendors/ciyuantong/models'),
      { gatewayManager: { getStatus: () => ({ state: 'ready' }) } } as never,
    );

    expect(handled).toBe(true);
    expect(discoverProviderModelsMock).toHaveBeenCalledWith('ciyuantong', 'sk-test-key');
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, {
      success: true,
      models: [{ id: 'deepseek-chat', name: 'deepseek-chat' }],
    });
  });

  it('returns an error response without leaking the API key', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({ apiKey: 'sk-secret-key' });
    discoverProviderModelsMock.mockRejectedValueOnce(new Error('Provider rejected the API key'));

    await handleProviderRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/provider-vendors/ciyuantong/models'),
      { gatewayManager: { getStatus: () => ({ state: 'ready' }) } } as never,
    );

    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 400, {
      success: false,
      error: 'Provider rejected the API key',
    });
    expect(JSON.stringify(sendJsonMock.mock.calls)).not.toContain('sk-secret-key');
  });
});
