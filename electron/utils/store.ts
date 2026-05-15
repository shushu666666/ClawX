/**
 * Persistent Storage
 * Electron-store wrapper for application settings
 */

import { randomBytes } from 'crypto';
import { app } from 'electron';
import type { BrandingOverrides } from '../../shared/branding';
import { resolveSupportedLanguage } from '../../shared/language';
import {
  DEFAULT_APP_LOG_RETENTION_DAYS,
  DEFAULT_AUDIT_LOG_RETENTION_DAYS,
  DEFAULT_LOG_FILE_MAX_SIZE_MB,
  normalizeAppLogLevel,
  normalizeAuditMode,
  normalizeLogFileMaxSizeMb,
  normalizeLogRetentionDays,
  type AppLogLevel,
  type AuditMode,
} from '../../shared/logging';
import {
  DEFAULT_DREAM_MEMORY_PROMOTION_SPEED,
  type DreamMemoryPromotionSpeed,
} from '../../shared/dream-memory';

type ChatProcessDisplayMode = 'all' | 'files' | 'hidden';
type AssistantMessageStyle = 'bubble' | 'stream';

// Lazy-load electron-store (ESM module)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let settingsStoreInstance: any = null;

/**
 * Generate a random token for gateway authentication
 */
function generateToken(): string {
  return `clawx-${randomBytes(16).toString('hex')}`;
}

/**
 * Application settings schema
 */
export interface AppSettings {
  // General
  theme: 'light' | 'dark' | 'system';
  language: string;
  startMinimized: boolean;
  launchAtStartup: boolean;
  telemetryEnabled: boolean;
  logLevel: AppLogLevel;
  auditEnabled: boolean;
  auditMode: AuditMode;
  appLogRetentionDays: number;
  auditLogRetentionDays: number;
  logFileMaxSizeMb: number;
  brandingOverrides: BrandingOverrides;
  chatProcessDisplayMode: ChatProcessDisplayMode;
  hideInternalRoutineProcesses: boolean;
  assistantMessageStyle: AssistantMessageStyle;
  chatFontScale: number;
  dreamModeEnabled: boolean;
  dreamMemoryPromotionSpeed: DreamMemoryPromotionSpeed;
  machineId: string;
  hasReportedInstall: boolean;

  // Gateway
  gatewayAutoStart: boolean;
  gatewayPort: number;
  gatewayToken: string;
  proxyEnabled: boolean;
  proxyServer: string;
  proxyHttpServer: string;
  proxyHttpsServer: string;
  proxyAllServer: string;
  proxyBypassRules: string;

  // Update
  updateChannel: 'stable' | 'beta' | 'dev';
  autoCheckUpdate: boolean;
  autoDownloadUpdate: boolean;
  skippedVersions: string[];

  // UI State
  sidebarCollapsed: boolean;
  devModeUnlocked: boolean;
  deepAiExternalToken: string;
  setupComplete: boolean;

  // Presets
  selectedBundles: string[];
  enabledSkills: string[];
  disabledSkills: string[];
}

/**
 * Default settings
 */
function getSystemLocale(): string {
  const preferredLanguages = typeof app.getPreferredSystemLanguages === 'function'
    ? app.getPreferredSystemLanguages()
    : [];
  return preferredLanguages[0]
    || (typeof app.getLocale === 'function' ? app.getLocale() : '')
    || Intl.DateTimeFormat().resolvedOptions().locale
    || 'en';
}

function createDefaultSettings(): AppSettings {
  return {
    // General
    theme: 'system',
    language: resolveSupportedLanguage(getSystemLocale()),
    startMinimized: false,
    launchAtStartup: false,
    telemetryEnabled: true,
    logLevel: normalizeAppLogLevel('debug'),
    auditEnabled: true,
    auditMode: normalizeAuditMode('minimal'),
    appLogRetentionDays: normalizeLogRetentionDays(DEFAULT_APP_LOG_RETENTION_DAYS, DEFAULT_APP_LOG_RETENTION_DAYS),
    auditLogRetentionDays: normalizeLogRetentionDays(DEFAULT_AUDIT_LOG_RETENTION_DAYS, DEFAULT_AUDIT_LOG_RETENTION_DAYS),
    logFileMaxSizeMb: normalizeLogFileMaxSizeMb(DEFAULT_LOG_FILE_MAX_SIZE_MB, DEFAULT_LOG_FILE_MAX_SIZE_MB),
    brandingOverrides: {},
    chatProcessDisplayMode: 'files',
    hideInternalRoutineProcesses: true,
    assistantMessageStyle: 'stream',
    chatFontScale: 100,
    dreamModeEnabled: false,
    dreamMemoryPromotionSpeed: DEFAULT_DREAM_MEMORY_PROMOTION_SPEED,
    machineId: '',
    hasReportedInstall: false,

    // Gateway
    gatewayAutoStart: true,
    gatewayPort: 18789,
    gatewayToken: generateToken(),
    proxyEnabled: false,
    proxyServer: '',
    proxyHttpServer: '',
    proxyHttpsServer: '',
    proxyAllServer: '',
    proxyBypassRules: '<local>;localhost;127.0.0.1;::1',

    // Update
    updateChannel: 'stable',
    autoCheckUpdate: true,
    autoDownloadUpdate: false,
    skippedVersions: [],

    // UI State
    sidebarCollapsed: false,
    devModeUnlocked: false,
    deepAiExternalToken: '',
    setupComplete: false,

    // Presets
    selectedBundles: ['productivity', 'developer'],
    enabledSkills: [],
    disabledSkills: [],
  };
}

/**
 * Get the settings store instance (lazy initialization)
 */
async function getSettingsStore() {
  if (!settingsStoreInstance) {
    const Store = (await import('electron-store')).default;
    settingsStoreInstance = new Store<AppSettings>({
      name: 'settings',
      defaults: createDefaultSettings(),
    });
  }
  return settingsStoreInstance;
}

/**
 * Get a setting value
 */
export async function getSetting<K extends keyof AppSettings>(key: K): Promise<AppSettings[K]> {
  const store = await getSettingsStore();
  return store.get(key);
}

/**
 * Set a setting value
 */
export async function setSetting<K extends keyof AppSettings>(
  key: K,
  value: AppSettings[K]
): Promise<void> {
  const store = await getSettingsStore();
  store.set(key, value);
}

/**
 * Get all settings
 */
export async function getAllSettings(): Promise<AppSettings> {
  const store = await getSettingsStore();
  return store.store;
}

/**
 * Reset settings to defaults
 */
export async function resetSettings(): Promise<void> {
  const store = await getSettingsStore();
  store.clear();
}

/**
 * Export settings to JSON
 */
export async function exportSettings(): Promise<string> {
  const store = await getSettingsStore();
  return JSON.stringify(store.store, null, 2);
}

/**
 * Import settings from JSON
 */
export async function importSettings(json: string): Promise<void> {
  try {
    const settings = JSON.parse(json);
    const store = await getSettingsStore();
    store.set(settings);
  } catch {
    throw new Error('Invalid settings JSON');
  }
}
