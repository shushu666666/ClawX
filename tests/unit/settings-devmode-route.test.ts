import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';

const parseJsonBodyMock = vi.fn();
const sendJsonMock = vi.fn();
const setSettingMock = vi.fn();
const getAllSettingsMock = vi.fn();
const syncControlUiDevModeToOpenClawConfigMock = vi.fn();
const emitMutationAuditMock = vi.fn();

vi.mock('@electron/api/route-utils', () => ({
  parseJsonBody: (...args: unknown[]) => parseJsonBodyMock(...args),
  sendJson: (...args: unknown[]) => sendJsonMock(...args),
  isGatewayTransitioning: vi.fn(() => false),
}));

vi.mock('@electron/utils/store', () => ({
  setSetting: (...args: unknown[]) => setSettingMock(...args),
  getAllSettings: (...args: unknown[]) => getAllSettingsMock(...args),
  getSetting: vi.fn(),
  resetSettings: vi.fn(),
}));

vi.mock('@electron/utils/openclaw-auth', () => ({
  syncControlUiDevModeToOpenClawConfig: (...args: unknown[]) =>
    syncControlUiDevModeToOpenClawConfigMock(...args),
}));

vi.mock('@electron/main/proxy', () => ({ applyProxySettings: vi.fn() }));
vi.mock('@electron/main/launch-at-startup', () => ({ syncLaunchAtStartupSettingFromStore: vi.fn() }));
vi.mock('@electron/main/menu', () => ({ createMenu: vi.fn() }));
vi.mock('@electron/main/tray', () => ({ refreshTray: vi.fn() }));
vi.mock('@electron/utils/openclaw-proxy', () => ({ syncProxyConfigToOpenClaw: vi.fn() }));
vi.mock('@electron/utils/dream-mode', () => ({ syncDreamModeToOpenClawConfig: vi.fn() }));
vi.mock('@electron/utils/logging-config', () => ({
  applyRuntimeLoggingSettings: vi.fn(),
  patchTouchesLoggingSettings: vi.fn(() => false),
}));
vi.mock('@electron/api/audit-utils', () => ({
  emitMutationAudit: (...args: unknown[]) => emitMutationAuditMock(...args),
}));

describe('handleSettingsRoutes Developer Mode sync', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getAllSettingsMock.mockResolvedValue({
      devModeUnlocked: true,
      dreamModeEnabled: false,
      dreamMemoryPromotionSpeed: 'balanced',
    });
  });

  it('syncs OpenClaw Control UI enablement and restarts the gateway when Developer Mode changes', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({ value: true });
    const restart = vi.fn().mockResolvedValue(undefined);
    const { handleSettingsRoutes } = await import('@electron/api/routes/settings');

    const handled = await handleSettingsRoutes(
      { method: 'PUT' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/settings/devModeUnlocked'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          restart,
        },
      } as never,
    );

    expect(handled).toBe(true);
    expect(setSettingMock).toHaveBeenCalledWith('devModeUnlocked', true);
    expect(syncControlUiDevModeToOpenClawConfigMock).toHaveBeenCalledWith(true);
    expect(restart).toHaveBeenCalledTimes(1);
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, { success: true });
  });

  it('rejects DEEP_AI_EXTERNAL_TOKEN values shorter than twelve characters', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({ value: 'short' });
    const { handleSettingsRoutes } = await import('@electron/api/routes/settings');

    const handled = await handleSettingsRoutes(
      { method: 'PUT' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/settings/deepAiExternalToken'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          restart: vi.fn(),
        },
      } as never,
    );

    expect(handled).toBe(true);
    expect(setSettingMock).not.toHaveBeenCalledWith('deepAiExternalToken', expect.anything());
    expect(sendJsonMock).toHaveBeenCalledWith(
      expect.anything(),
      400,
      { success: false, error: 'DEEP_AI_EXTERNAL_TOKEN must be at least 12 characters' },
    );
  });

  it('trims DEEP_AI_EXTERNAL_TOKEN values before saving', async () => {
    parseJsonBodyMock.mockResolvedValueOnce({ value: '  external-token-123  ' });
    const { handleSettingsRoutes } = await import('@electron/api/routes/settings');

    const handled = await handleSettingsRoutes(
      { method: 'PUT' } as IncomingMessage,
      {} as ServerResponse,
      new URL('http://127.0.0.1:13210/api/settings/deepAiExternalToken'),
      {
        gatewayManager: {
          getStatus: () => ({ state: 'running' }),
          restart: vi.fn(),
        },
      } as never,
    );

    expect(handled).toBe(true);
    expect(setSettingMock).toHaveBeenCalledWith('deepAiExternalToken', 'external-token-123');
    expect(sendJsonMock).toHaveBeenCalledWith(expect.anything(), 200, { success: true });
  });
});
