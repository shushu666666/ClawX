import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';

const getSettingMock = vi.fn();
const sendJsonMock = vi.fn();

vi.mock('@electron/utils/store', () => ({
  getSetting: (...args: unknown[]) => getSettingMock(...args),
}));

vi.mock('@electron/api/route-utils', () => ({
  parseJsonBody: vi.fn(),
  sendJson: (...args: unknown[]) => sendJsonMock(...args),
}));

describe('handleGatewayRoutes OpenClaw Control UI', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('rejects Control UI URL requests when Developer Mode is disabled without exposing port or token', async () => {
    getSettingMock.mockResolvedValueOnce(false);
    const getStatus = vi.fn();
    const { handleGatewayRoutes } = await import('@electron/api/routes/gateway');

    const handled = await handleGatewayRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/gateway/control-ui'),
      { gatewayManager: { getStatus } } as never,
    );

    expect(handled).toBe(true);
    expect(getStatus).not.toHaveBeenCalled();
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 403, {
      success: false,
      error: 'OpenClaw Console is only available in Developer Mode',
    });
    const payload = sendJsonMock.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(payload).not.toHaveProperty('port');
    expect(payload).not.toHaveProperty('token');
    expect(payload).not.toHaveProperty('url');
  });

  it('returns the Control UI URL only when Developer Mode is enabled', async () => {
    getSettingMock
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce('clawx-token');
    const { handleGatewayRoutes } = await import('@electron/api/routes/gateway');

    const handled = await handleGatewayRoutes(
      { method: 'GET' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/gateway/control-ui'),
      {
        gatewayManager: {
          getStatus: () => ({ port: 19999 }),
        },
      } as never,
    );

    expect(handled).toBe(true);
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, {
      success: true,
      url: 'http://127.0.0.1:19999/#token=clawx-token',
      token: 'clawx-token',
      port: 19999,
    });
  });
});
