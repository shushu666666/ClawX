import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';

const getSettingMock = vi.fn();
const parseJsonBodyMock = vi.fn();
const readFileMock = vi.fn();
const sendJsonMock = vi.fn();

vi.mock('@electron/utils/store', () => ({
  getSetting: (...args: unknown[]) => getSettingMock(...args),
}));

vi.mock('@electron/api/route-utils', () => ({
  parseJsonBody: (...args: unknown[]) => parseJsonBodyMock(...args),
  sendJson: (...args: unknown[]) => sendJsonMock(...args),
}));

vi.mock('fs/promises', () => ({
  default: {
    readFile: (...args: unknown[]) => readFileMock(...args),
  },
  readFile: (...args: unknown[]) => readFileMock(...args),
}));

describe('handleGatewayRoutes OpenClaw Control UI', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    readFileMock.mockImplementation(async (filePath: string) => Buffer.from(`bytes:${filePath}`));
  });

  it('forwards multi-file chat sends as OpenClaw attachments', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:main',
      message: 'Compare these files',
      idempotencyKey: 'media-key',
      media: [
        {
          filePath: 'D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png',
          mimeType: 'text/plain',
          fileName: 'first image.png',
        },
        {
          filePath: 'D:\\AI\\Deep AI Worker\\ClawX\\uploads\\second image.png',
          mimeType: 'text/markdown',
          fileName: 'second image.png',
        },
      ],
    });
    const rpc = vi.fn().mockResolvedValue({ runId: 'run-media' });
    const { handleGatewayRoutes } = await import('@electron/api/routes/gateway');

    const handled = await handleGatewayRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/chat/send-with-media'),
      { gatewayManager: { rpc } } as never,
    );

    expect(handled).toBe(true);
    expect(rpc).toHaveBeenCalledWith(
      'chat.send',
      expect.objectContaining({
        sessionKey: 'agent:main:main',
        message: 'Compare these files',
        attachments: [
          {
            content: Buffer.from('bytes:D:\\AI\\Deep AI Worker\\ClawX\\uploads\\first image.png').toString('base64'),
            mimeType: 'text/plain',
            fileName: 'first image.png',
          },
          {
            content: Buffer.from('bytes:D:\\AI\\Deep AI Worker\\ClawX\\uploads\\second image.png').toString('base64'),
            mimeType: 'text/markdown',
            fileName: 'second image.png',
          },
        ],
      }),
      120000,
    );
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, {
      success: true,
      result: { runId: 'run-media' },
    });
  });

  it('does not duplicate attachment references in the message body', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({
      sessionKey: 'agent:main:main',
      message: 'Process the attached file(s).',
      idempotencyKey: 'image-key',
      media: [
        {
          filePath: 'D:\\AI\\Deep AI Worker\\ClawX\\uploads\\image.png',
          mimeType: 'image/png',
          fileName: 'image.png',
        },
      ],
    });
    const rpc = vi.fn().mockResolvedValue({ runId: 'run-image' });
    const { handleGatewayRoutes } = await import('@electron/api/routes/gateway');

    await handleGatewayRoutes(
      { method: 'POST' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/chat/send-with-media'),
      { gatewayManager: { rpc } } as never,
    );

    const rpcPayload = rpc.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(rpcPayload).toMatchObject({
      message: 'Process the attached file(s).',
      attachments: [
        {
          content: Buffer.from('bytes:D:\\AI\\Deep AI Worker\\ClawX\\uploads\\image.png').toString('base64'),
          mimeType: 'image/png',
          fileName: 'image.png',
        },
      ],
    });
    expect(String(rpcPayload.message)).not.toContain('[media attached');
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
