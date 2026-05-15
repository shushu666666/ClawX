// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSettingMock = vi.hoisted(() => vi.fn());

vi.mock('@electron/utils/store', () => ({
  getSetting: (...args: unknown[]) => getSettingMock(...args),
}));

describe('Host API authentication', () => {
  beforeEach(() => {
    vi.resetModules();
    getSettingMock.mockReset();
  });

  it('accepts the internal per-session Host API token before checking external fallback auth', async () => {
    const {
      isHostApiTokenAccepted,
      getHostApiAuthKind,
      setHostApiToken,
    } = await import('@electron/api/host-api-auth');

    setHostApiToken('internal-token');

    await expect(isHostApiTokenAccepted('internal-token')).resolves.toBe(true);
    await expect(getHostApiAuthKind('internal-token')).resolves.toBe('internal');
    expect(getSettingMock).not.toHaveBeenCalled();
  });

  it('accepts DEEP_AI_EXTERNAL_TOKEN only when Developer Mode is enabled', async () => {
    getSettingMock.mockImplementation(async (key: string) => {
      if (key === 'devModeUnlocked') return true;
      if (key === 'deepAiExternalToken') return '  external-token-123  ';
      return undefined;
    });

    const {
      isHostApiTokenAccepted,
      getHostApiAuthKind,
      setHostApiToken,
    } = await import('@electron/api/host-api-auth');

    setHostApiToken('internal-token');

    await expect(isHostApiTokenAccepted('external-token-123')).resolves.toBe(true);
    await expect(getHostApiAuthKind('external-token-123')).resolves.toBe('external');
    await expect(isHostApiTokenAccepted('wrong-token')).resolves.toBe(false);
  });

  it('rejects DEEP_AI_EXTERNAL_TOKEN fallback when Developer Mode is disabled', async () => {
    getSettingMock.mockImplementation(async (key: string) => {
      if (key === 'devModeUnlocked') return false;
      if (key === 'deepAiExternalToken') return 'external-token-123';
      return undefined;
    });

    const {
      isHostApiTokenAccepted,
      setHostApiToken,
    } = await import('@electron/api/host-api-auth');

    setHostApiToken('internal-token');

    await expect(isHostApiTokenAccepted('external-token-123')).resolves.toBe(false);
  });

  it('ignores external fallback tokens shorter than twelve characters', async () => {
    getSettingMock.mockImplementation(async (key: string) => {
      if (key === 'devModeUnlocked') return true;
      if (key === 'deepAiExternalToken') return 'too-short';
      return undefined;
    });

    const {
      isHostApiTokenAccepted,
      setHostApiToken,
    } = await import('@electron/api/host-api-auth');

    setHostApiToken('internal-token');

    await expect(isHostApiTokenAccepted('too-short')).resolves.toBe(false);
  });

  it('allows external tokens to call only the LAN demo Host API routes', async () => {
    const { isExternalHostApiRouteAllowed } = await import('@electron/api/host-api-auth');

    expect(isExternalHostApiRouteAllowed('GET', '/api/agents')).toBe(true);
    expect(isExternalHostApiRouteAllowed('GET', '/api/gateway/status')).toBe(true);
    expect(isExternalHostApiRouteAllowed('GET', '/api/gateway/health')).toBe(true);
    expect(isExternalHostApiRouteAllowed('POST', '/api/gateway/start')).toBe(true);
    expect(isExternalHostApiRouteAllowed('POST', '/api/chat/send-with-media')).toBe(true);
    expect(isExternalHostApiRouteAllowed('POST', '/api/sessions/history')).toBe(true);

    expect(isExternalHostApiRouteAllowed('GET', '/api/settings')).toBe(false);
    expect(isExternalHostApiRouteAllowed('POST', '/api/gateway/stop')).toBe(false);
    expect(isExternalHostApiRouteAllowed('POST', '/api/files/save-file')).toBe(false);
    expect(isExternalHostApiRouteAllowed('DELETE', '/api/agents/main')).toBe(false);
  });
});
