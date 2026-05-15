import type { IncomingMessage, ServerResponse } from 'http';
import { applyProxySettings } from '../../main/proxy';
import { syncLaunchAtStartupSettingFromStore } from '../../main/launch-at-startup';
import { createMenu } from '../../main/menu';
import { refreshTray } from '../../main/tray';
import { syncProxyConfigToOpenClaw } from '../../utils/openclaw-proxy';
import { syncControlUiDevModeToOpenClawConfig } from '../../utils/openclaw-auth';
import { getAllSettings, getSetting, resetSettings, setSetting, type AppSettings } from '../../utils/store';
import { syncDreamModeToOpenClawConfig } from '../../utils/dream-mode';
import { normalizeDreamMemoryPromotionSpeed } from '../../../shared/dream-memory';
import {
  normalizeDeepAiExternalToken,
  validateDeepAiExternalToken,
} from '../../../shared/deep-ai-external-token';
import { applyRuntimeLoggingSettings, patchTouchesLoggingSettings } from '../../utils/logging-config';
import { getProviderService } from '../../services/providers/provider-service';
import {
  getGeneratedOutputRootConfigKey,
  getOpenClawGeneratedOutputRoot,
  setOpenClawGeneratedOutputRoot,
  unsetOpenClawGeneratedOutputRoot,
} from '../../utils/openclaw-generated-output-root';
import type { HostApiContext } from '../context';
import { emitMutationAudit } from '../audit-utils';
import { parseJsonBody, sendJson, isGatewayTransitioning } from '../route-utils';

async function handleProxySettingsChange(ctx: HostApiContext): Promise<void> {
  const settings = await getAllSettings();
  await syncProxyConfigToOpenClaw(settings, { preserveExistingWhenDisabled: false });
  await applyProxySettings(settings);
  if (ctx.gatewayManager.getStatus().state === 'running') {
    await ctx.gatewayManager.restart();
  }
}

function patchTouchesProxy(patch: Partial<AppSettings>): boolean {
  return Object.keys(patch).some((key) => (
    key === 'proxyEnabled' ||
    key === 'proxyServer' ||
    key === 'proxyHttpServer' ||
    key === 'proxyHttpsServer' ||
    key === 'proxyAllServer' ||
    key === 'proxyBypassRules'
  ));
}

function patchTouchesLaunchAtStartup(patch: Partial<AppSettings>): boolean {
  return Object.prototype.hasOwnProperty.call(patch, 'launchAtStartup');
}

function patchTouchesNativeMenus(patch: Partial<AppSettings>): boolean {
  return Object.prototype.hasOwnProperty.call(patch, 'language')
    || Object.prototype.hasOwnProperty.call(patch, 'brandingOverrides');
}

function patchTouchesDreamMode(patch: Partial<AppSettings>): boolean {
  return Object.prototype.hasOwnProperty.call(patch, 'dreamModeEnabled')
    || Object.prototype.hasOwnProperty.call(patch, 'dreamMemoryPromotionSpeed');
}

function patchTouchesGatewayConfig(patch: Partial<AppSettings>): boolean {
  return patchTouchesProxy(patch)
    || patchTouchesDreamMode(patch)
    || Object.prototype.hasOwnProperty.call(patch, 'devModeUnlocked');
}

function settingTouchesGatewayConfig(key: keyof AppSettings): boolean {
  return key === 'dreamModeEnabled'
    || key === 'dreamMemoryPromotionSpeed'
    || key === 'devModeUnlocked'
    || key === 'proxyEnabled'
    || key === 'proxyServer'
    || key === 'proxyHttpServer'
    || key === 'proxyHttpsServer'
    || key === 'proxyAllServer'
    || key === 'proxyBypassRules';
}

function normalizeSettingsPatch(patch: Partial<AppSettings>): Partial<AppSettings> {
  if (!Object.prototype.hasOwnProperty.call(patch, 'deepAiExternalToken')) {
    return patch;
  }
  return {
    ...patch,
    deepAiExternalToken: normalizeDeepAiExternalToken(patch.deepAiExternalToken),
  };
}

function scheduleHostApiRebind(ctx: HostApiContext): void {
  const restartHostApiServer = ctx.restartHostApiServer;
  if (!restartHostApiServer) return;
  setTimeout(() => {
    void restartHostApiServer().catch((error) => {
      console.warn('Failed to rebind Host API server after settings change:', error);
    });
  }, 0);
}

async function refreshNativeMenus(ctx: HostApiContext): Promise<void> {
  await createMenu();
  await refreshTray(ctx.mainWindow);
}

async function syncDreamModeAndRestartIfNeeded(
  ctx: HostApiContext,
  enabled: boolean,
  promotionSpeed: AppSettings['dreamMemoryPromotionSpeed'],
): Promise<void> {
  await syncDreamModeToOpenClawConfig(enabled, normalizeDreamMemoryPromotionSpeed(promotionSpeed));
  if (ctx.gatewayManager.getStatus().state === 'running') {
    await ctx.gatewayManager.restart();
  }
}

async function syncControlUiDevModeAndRestartIfNeeded(
  ctx: HostApiContext,
  devModeUnlocked: boolean,
): Promise<void> {
  await syncControlUiDevModeToOpenClawConfig(devModeUnlocked);
  if (ctx.gatewayManager.getStatus().state === 'running') {
    await ctx.gatewayManager.restart();
  }
}

export async function handleSettingsRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: HostApiContext,
): Promise<boolean> {
  if (url.pathname === '/api/settings/openclaw-generated-output-root' && req.method === 'GET') {
    sendJson(res, 200, {
      key: getGeneratedOutputRootConfigKey(),
      value: await getOpenClawGeneratedOutputRoot(),
    });
    return true;
  }

  if (url.pathname === '/api/settings/openclaw-generated-output-root' && req.method === 'PUT') {
    if (isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const startedAt = Date.now();
    try {
      const body = await parseJsonBody<{ value?: string }>(req);
      const value = typeof body.value === 'string' ? body.value : '';
      const nextValue = await setOpenClawGeneratedOutputRoot(value);
      ctx.gatewayManager.debouncedReload();
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: getGeneratedOutputRootConfigKey(),
        result: 'success',
        changedKeys: [getGeneratedOutputRootConfigKey()],
        metadata: {
          scope: 'single',
          source: 'openclaw-config',
        },
      });
      sendJson(res, 200, { success: true, value: nextValue });
    } catch (error) {
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: getGeneratedOutputRootConfigKey(),
        result: 'failure',
        changedKeys: [getGeneratedOutputRootConfigKey()],
        error,
      });
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/settings/openclaw-generated-output-root' && req.method === 'DELETE') {
    if (isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const startedAt = Date.now();
    try {
      await unsetOpenClawGeneratedOutputRoot();
      ctx.gatewayManager.debouncedReload();
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: getGeneratedOutputRootConfigKey(),
        result: 'success',
        changedKeys: [getGeneratedOutputRootConfigKey()],
        metadata: {
          scope: 'single',
          source: 'openclaw-config',
          unset: true,
        },
      });
      sendJson(res, 200, { success: true, value: '' });
    } catch (error) {
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: getGeneratedOutputRootConfigKey(),
        result: 'failure',
        changedKeys: [getGeneratedOutputRootConfigKey()],
        error,
      });
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/settings' && req.method === 'GET') {
    const settings = await getAllSettings();
    if (!settings.setupComplete && await getProviderService().getDefaultAccountId()) {
      settings.setupComplete = true;
      await setSetting('setupComplete', true);
    }
    sendJson(res, 200, settings);
    return true;
  }

  if (url.pathname === '/api/settings' && req.method === 'PUT') {
    const startedAt = Date.now();
    try {
      const rawPatch = await parseJsonBody<Partial<AppSettings>>(req);
      const tokenError = Object.prototype.hasOwnProperty.call(rawPatch, 'deepAiExternalToken')
        ? validateDeepAiExternalToken(rawPatch.deepAiExternalToken)
        : null;
      if (tokenError) {
        sendJson(res, 400, { success: false, error: tokenError });
        return true;
      }
      const patch = normalizeSettingsPatch(rawPatch);
      const shouldRebindHostApi = Object.prototype.hasOwnProperty.call(patch, 'devModeUnlocked');
      if (patchTouchesGatewayConfig(patch) && isGatewayTransitioning(ctx)) {
        sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
        return true;
      }
      const entries = Object.entries(patch) as Array<[keyof AppSettings, AppSettings[keyof AppSettings]]>;
      for (const [key, value] of entries) {
        await setSetting(key, value);
      }
      if (patchTouchesLoggingSettings(patch)) {
        applyRuntimeLoggingSettings(patch);
      }
      if (patchTouchesProxy(patch)) {
        await handleProxySettingsChange(ctx);
      }
      if (patchTouchesLaunchAtStartup(patch)) {
        await syncLaunchAtStartupSettingFromStore();
      }
      if (patchTouchesNativeMenus(patch)) {
        await refreshNativeMenus(ctx);
      }
      if (patchTouchesDreamMode(patch)) {
        const settings = await getAllSettings();
        await syncDreamModeAndRestartIfNeeded(ctx, settings.dreamModeEnabled, settings.dreamMemoryPromotionSpeed);
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'devModeUnlocked')) {
        const settings = await getAllSettings();
        await syncControlUiDevModeAndRestartIfNeeded(ctx, settings.devModeUnlocked);
      }
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: 'application',
        result: Object.keys(patch).length === 0 ? 'noop' : 'success',
        changedKeys: Object.keys(patch),
        metadata: {
          scope: 'bulk',
          changedSettingCount: Object.keys(patch).length,
        },
        force: patchTouchesLoggingSettings(patch),
      });
      sendJson(res, 200, { success: true });
      if (shouldRebindHostApi) {
        scheduleHostApiRebind(ctx);
      }
    } catch (error) {
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: 'application',
        result: 'failure',
        error,
      });
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname.startsWith('/api/settings/') && req.method === 'GET') {
    const key = url.pathname.slice('/api/settings/'.length) as keyof AppSettings;
    try {
      sendJson(res, 200, { value: await getSetting(key) });
    } catch (error) {
      sendJson(res, 404, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname.startsWith('/api/settings/') && req.method === 'PUT') {
    const key = url.pathname.slice('/api/settings/'.length) as keyof AppSettings;
    if (settingTouchesGatewayConfig(key) && isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const startedAt = Date.now();
    try {
      const body = await parseJsonBody<{ value: AppSettings[keyof AppSettings] }>(req);
      const tokenError = key === 'deepAiExternalToken'
        ? validateDeepAiExternalToken(body.value)
        : null;
      if (tokenError) {
        sendJson(res, 400, { success: false, error: tokenError });
        return true;
      }
      const value = key === 'deepAiExternalToken'
        ? normalizeDeepAiExternalToken(body.value)
        : body.value;
      await setSetting(key, value as AppSettings[keyof AppSettings]);
      if (
        key === 'logLevel'
        || key === 'auditEnabled'
        || key === 'auditMode'
        || key === 'appLogRetentionDays'
        || key === 'auditLogRetentionDays'
        || key === 'logFileMaxSizeMb'
      ) {
        applyRuntimeLoggingSettings({ [key]: value } as Partial<AppSettings>);
      }
      if (
        key === 'proxyEnabled' ||
        key === 'proxyServer' ||
        key === 'proxyHttpServer' ||
        key === 'proxyHttpsServer' ||
        key === 'proxyAllServer' ||
        key === 'proxyBypassRules'
      ) {
        await handleProxySettingsChange(ctx);
      }
      if (key === 'launchAtStartup') {
        await syncLaunchAtStartupSettingFromStore();
      }
      if (key === 'language' || key === 'brandingOverrides') {
        await refreshNativeMenus(ctx);
      }
      if (key === 'dreamModeEnabled' || key === 'dreamMemoryPromotionSpeed') {
        const settings = await getAllSettings();
        await syncDreamModeAndRestartIfNeeded(ctx, settings.dreamModeEnabled, settings.dreamMemoryPromotionSpeed);
      }
      if (key === 'devModeUnlocked') {
        const settings = await getAllSettings();
        await syncControlUiDevModeAndRestartIfNeeded(ctx, settings.devModeUnlocked);
      }
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: String(key),
        result: 'success',
        changedKeys: [String(key)],
        metadata: {
          scope: 'single',
        },
        force: key === 'logLevel'
          || key === 'auditEnabled'
          || key === 'auditMode'
          || key === 'appLogRetentionDays'
          || key === 'auditLogRetentionDays'
          || key === 'logFileMaxSizeMb',
      });
      sendJson(res, 200, { success: true });
      if (key === 'devModeUnlocked') {
        scheduleHostApiRebind(ctx);
      }
    } catch (error) {
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.update',
        resourceType: 'settings',
        resourceId: String(key),
        result: 'failure',
        changedKeys: [String(key)],
        error,
      });
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  if (url.pathname === '/api/settings/reset' && req.method === 'POST') {
    if (isGatewayTransitioning(ctx)) {
      sendJson(res, 409, { success: false, error: 'Gateway is restarting, please try again later' });
      return true;
    }
    const startedAt = Date.now();
    try {
      await resetSettings();
      const settings = await getAllSettings();
      applyRuntimeLoggingSettings({
        logLevel: settings.logLevel,
        auditEnabled: settings.auditEnabled,
        auditMode: settings.auditMode,
        appLogRetentionDays: settings.appLogRetentionDays,
        auditLogRetentionDays: settings.auditLogRetentionDays,
        logFileMaxSizeMb: settings.logFileMaxSizeMb,
      });
      await handleProxySettingsChange(ctx);
      await syncLaunchAtStartupSettingFromStore();
      await refreshNativeMenus(ctx);
      await syncDreamModeAndRestartIfNeeded(ctx, settings.dreamModeEnabled, settings.dreamMemoryPromotionSpeed);
      await syncControlUiDevModeAndRestartIfNeeded(ctx, settings.devModeUnlocked);
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.reset',
        resourceType: 'settings',
        resourceId: 'application',
        result: 'success',
        changedKeys: ['*'],
        metadata: {
          scope: 'reset',
        },
        force: true,
      });
      sendJson(res, 200, { success: true, settings });
      scheduleHostApiRebind(ctx);
    } catch (error) {
      emitMutationAudit(req, ctx, {
        startedAt,
        action: 'settings.reset',
        resourceType: 'settings',
        resourceId: 'application',
        result: 'failure',
        error,
        force: true,
      });
      sendJson(res, 500, { success: false, error: String(error) });
    }
    return true;
  }

  return false;
}
