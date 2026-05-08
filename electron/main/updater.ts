/**
 * Auto-Updater Module
 * Handles automatic application updates using electron-updater
 *
 * Update providers are configured in electron-builder.yml (OSS primary, GitHub fallback).
 * For prerelease channels (alpha, beta), the feed URL is overridden at runtime
 * to point at the channel-specific OSS directory (e.g. /alpha/, /beta/).
 */
import type { UpdateInfo, ProgressInfo, UpdateDownloadedEvent } from 'electron-updater';
import { BrowserWindow, app, ipcMain } from 'electron';
import { logger } from '../utils/logger';
import { EventEmitter } from 'events';
import { setQuitting } from './app-state';

/** Base CDN URL (without trailing channel path) */
const OSS_BASE_URL = 'https://deep-ai-worker-1253696187.cos.ap-guangzhou.myqcloud.com/deepclaw';
const DEV_UPDATE_CHECK_MESSAGE = 'Update check skipped (dev mode - app is not packaged)';

type ElectronUpdaterModule = typeof import('electron-updater');
type AutoUpdaterInstance = NonNullable<ElectronUpdaterModule['autoUpdater']>;
type ElectronUpdaterModuleShape = Partial<ElectronUpdaterModule> & {
  default?: Partial<ElectronUpdaterModule>;
};

export interface UpdateStatus {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'installing' | 'error';
  info?: UpdateInfo;
  progress?: ProgressInfo;
  error?: string;
}

export interface UpdaterEvents {
  'status-changed': (status: UpdateStatus) => void;
  'checking-for-update': () => void;
  'update-available': (info: UpdateInfo) => void;
  'update-not-available': (info: UpdateInfo) => void;
  'download-progress': (progress: ProgressInfo) => void;
  'update-downloaded': (event: UpdateDownloadedEvent) => void;
  'error': (error: Error) => void;
}

/**
 * Detect the update channel from a semver version string.
 * e.g. "0.1.8-alpha.0" → "alpha", "1.0.0-beta.1" → "beta", "1.0.0" → "latest"
 */
function detectChannel(version: string): string {
  const match = version.match(/-([a-zA-Z]+)/);
  return match ? match[1] : 'latest';
}

function compareReleaseVersions(left: string, right: string): number {
  const normalize = (value: string) => value.trim().replace(/^v/i, '').split(/[.-]/);
  const leftParts = normalize(left);
  const rightParts = normalize(right);
  const maxLength = Math.max(leftParts.length, rightParts.length);

  for (let index = 0; index < maxLength; index += 1) {
    const leftPart = leftParts[index] ?? '0';
    const rightPart = rightParts[index] ?? '0';
    const leftNumber = Number(leftPart);
    const rightNumber = Number(rightPart);
    const bothNumeric = Number.isFinite(leftNumber) && Number.isFinite(rightNumber);

    if (bothNumeric) {
      if (leftNumber !== rightNumber) return leftNumber - rightNumber;
      continue;
    }

    const comparison = leftPart.localeCompare(rightPart);
    if (comparison !== 0) return comparison;
  }

  return 0;
}

function isMissingUpdateMetadataError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const normalized = message.toLowerCase();
  return (
    normalized.includes('cannot find channel') ||
    normalized.includes('update info') ||
    normalized.includes('.yml') ||
    normalized.includes('404')
  );
}

export function resolveElectronAutoUpdater(module: ElectronUpdaterModuleShape): AutoUpdaterInstance | null {
  return (module.autoUpdater ?? module.default?.autoUpdater ?? null) as AutoUpdaterInstance | null;
}

export class AppUpdater extends EventEmitter {
  private mainWindow: BrowserWindow | null = null;
  private status: UpdateStatus = { status: 'idle' };
  private autoInstallTimer: NodeJS.Timeout | null = null;
  private autoInstallCountdown = 0;
  private shouldAutoInstallAfterDownload = false;
  private updaterModulePromise: Promise<ElectronUpdaterModule | null> | null = null;
  private updaterModule: ElectronUpdaterModule | null = null;
  private autoUpdater: AutoUpdaterInstance | null = null;
  private updaterListenersReady = false;
  private preferredChannel = 'latest';
  private preferredAutoDownload = false;

  /** Delay (in seconds) before auto-installing a downloaded update. */
  private static readonly AUTO_INSTALL_DELAY_SECONDS = 5;

  constructor() {
    super();

    // EventEmitter treats an unhandled 'error' event as fatal. Keep a default
    // listener so updater failures surface in logs/UI without terminating main.
    this.on('error', (error: Error) => {
      logger.error('[Updater] AppUpdater emitted error:', error);
    });

    if (!app?.isPackaged) {
      logger.info('[Updater] Skipping electron-updater initialization in development mode');
      return;
    }
    
    // Override feed URL for prerelease channels so that
    // alpha -> /alpha/alpha-mac.yml, beta -> /beta/beta-mac.yml, etc.
    const version = app.getVersion();
    const channel = detectChannel(version);
    const feedUrl = OSS_BASE_URL;
    this.preferredChannel = channel;

    logger.info(`[Updater] Version: ${version}, channel: ${channel}, feedUrl: ${feedUrl}`);

    // Set channel so electron-updater requests the correct yml filename.
    // e.g. channel "alpha" → requests alpha-mac.yml, channel "latest" → requests latest-mac.yml
  }

  /**
   * Set the main window for sending update events
   */
  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window;
  }

  /**
   * Get current update status
   */
  getStatus(): UpdateStatus {
    return this.status;
  }

  /**
   * Setup auto-updater event listeners
   */
  private setupListeners(autoUpdater: AutoUpdaterInstance): void {
    autoUpdater.on('checking-for-update', () => {
      this.updateStatus({ status: 'checking' });
      this.emit('checking-for-update');
    });

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      this.updateStatus({ status: 'available', info });
      this.emit('update-available', info);
    });

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      this.updateStatus({ status: 'not-available', info });
      this.emit('update-not-available', info);
    });

    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      this.updateStatus({ status: 'downloading', progress });
      this.emit('download-progress', progress);
    });

    autoUpdater.on('update-downloaded', (event: UpdateDownloadedEvent) => {
      this.updateStatus({ status: 'downloaded', info: event });
      this.emit('update-downloaded', event);

      if (this.shouldAutoInstallAfterDownload) {
        this.startAutoInstallCountdown();
      }
    });

    autoUpdater.on('error', (error: Error) => {
      this.updateStatus({ status: 'error', error: error.message });
      this.emit('error', error);
    });
  }

  private async getAutoUpdater(): Promise<AutoUpdaterInstance | null> {
    if (!app.isPackaged && process.env.CLAWX_FORCE_DEV_UPDATER !== '1') {
      return null;
    }

    if (this.updaterModule) {
      return this.autoUpdater;
    }

    if (!this.updaterModulePromise) {
      this.updaterModulePromise = import('electron-updater')
        .then((module) => {
          const autoUpdater = resolveElectronAutoUpdater(module);
          if (!autoUpdater) {
            throw new Error('electron-updater did not expose autoUpdater');
          }

          autoUpdater.autoDownload = this.preferredAutoDownload;
          autoUpdater.autoInstallOnAppQuit = true;
          autoUpdater.logger = {
            info: (msg: string) => logger.info('[Updater]', msg),
            warn: (msg: string) => logger.warn('[Updater]', msg),
            error: (msg: string) => logger.error('[Updater]', msg),
            debug: (msg: string) => logger.debug('[Updater]', msg),
          };
          autoUpdater.channel = this.preferredChannel;
          autoUpdater.setFeedURL({
            provider: 'generic',
            url: OSS_BASE_URL,
            useMultipleRangeRequest: false,
          });

          if (!this.updaterListenersReady) {
            this.setupListeners(autoUpdater);
            this.updaterListenersReady = true;
          }

          this.updaterModule = module;
          this.autoUpdater = autoUpdater;
          return module;
        })
        .catch((error) => {
          this.updaterModulePromise = null;
          throw error;
        });
    }

    const module = await this.updaterModulePromise;
    return module ? resolveElectronAutoUpdater(module) : null;
  }

  /**
   * Update status and notify renderer
   */
  private updateStatus(newStatus: Partial<UpdateStatus>): void {
    this.status = {
      status: newStatus.status ?? this.status.status,
      info: newStatus.info,
      progress: newStatus.progress,
      error: newStatus.error,
    };
    this.sendToRenderer('update:status-changed', this.status);
  }

  /**
   * Send event to renderer process
   */
  private sendToRenderer(channel: string, data: unknown): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send(channel, data);
    }
  }

  /**
   * Check for updates.
   * electron-updater automatically tries providers defined in electron-builder.yml in order.
   *
   * In dev mode (not packed), autoUpdater.checkForUpdates() silently returns
   * null without emitting any events, so we must detect this and force a
   * final neutral status so the UI never gets stuck in 'checking'.
   */
  async checkForUpdates(): Promise<UpdateInfo | null> {
    if (!app?.isPackaged) {
      this.updateStatus({
        status: 'not-available',
        error: DEV_UPDATE_CHECK_MESSAGE,
      });
      return null;
    }

    try {
      const autoUpdater = await this.getAutoUpdater();
      if (!autoUpdater) {
        logger.info('[Updater] Skip checkForUpdates because application is not packed and dev update config is not forced');
        this.updateStatus({
          status: 'not-available',
          error: DEV_UPDATE_CHECK_MESSAGE,
        });
        return null;
      }

      const result = await autoUpdater.checkForUpdates();

      // In dev mode (app not packaged), autoUpdater silently returns null
      // without emitting ANY events (not even checking-for-update).
      // Detect this and force a neutral status so the UI never stays silent.
      if (result == null) {
        this.updateStatus({
          status: 'not-available',
          error: DEV_UPDATE_CHECK_MESSAGE,
        });
        return null;
      }

      const updateInfo = result.updateInfo || null;
      const currentVersion = app.getVersion();
      const remoteVersion = updateInfo?.version;

      // Guard against accidental downgrade if the update feed points at an
      // older package. We only surface an update when the remote version is
      // strictly newer than the installed version.
      if (remoteVersion && compareReleaseVersions(remoteVersion, currentVersion) <= 0) {
        logger.info(`[Updater] Ignoring non-newer version from feed. current=${currentVersion}, remote=${remoteVersion}`);
        this.updateStatus({ status: 'not-available', info: undefined, progress: undefined, error: undefined });
        return null;
      }

      // Safety net: if events somehow didn't fire, force a final state.
      if (this.status.status === 'checking' || this.status.status === 'idle') {
        this.updateStatus({ status: 'not-available' });
      }

      return updateInfo;
    } catch (error) {
      if (isMissingUpdateMetadataError(error)) {
        logger.info(`[Updater] Update metadata missing, treating as no update: ${String(error)}`);
        this.updateStatus({ status: 'not-available', info: undefined, progress: undefined, error: undefined });
        return null;
      }

      logger.error('[Updater] Check for updates failed:', error);
      this.updateStatus({ status: 'error', error: (error as Error).message || String(error) });
      throw error;
    }
  }

  /**
   * Download available update
   */
  async downloadUpdate(autoInstallAfterDownload = false): Promise<void> {
    this.shouldAutoInstallAfterDownload = autoInstallAfterDownload;
    if (!app?.isPackaged) {
      throw new Error('Update download is unavailable in development mode');
    }

    try {
      const autoUpdater = await this.getAutoUpdater();
      if (!autoUpdater) {
        throw new Error('Update download unavailable in dev mode');
      }
      await autoUpdater.downloadUpdate();
    } catch (error) {
      logger.error('[Updater] Download update failed:', error);
      throw error;
    }
  }

  /**
   * Install update and restart.
   *
   * On macOS, electron-updater delegates to Squirrel.Mac (ShipIt). The
   * native quitAndInstall() spawns ShipIt then internally calls app.quit().
   * However, the tray close handler in index.ts intercepts window close
   * and hides to tray unless isQuitting is true. Squirrel's internal quit
   * sometimes fails to trigger before-quit in time, so we set isQuitting
   * BEFORE calling quitAndInstall(). This lets the native quit flow close
   * the window cleanly while ShipIt runs independently to replace the app.
   */
  quitAndInstall(): void {
    if (!app?.isPackaged) {
      logger.warn('[Updater] quitAndInstall ignored in development mode');
      return;
    }

    logger.info('[Updater] quitAndInstall called');
    this.clearAutoInstallTimer();
    this.updateStatus({
      status: 'installing',
      info: this.status.info,
      progress: undefined,
      error: undefined,
    });
    this.sendToRenderer('update:install-started', {
      platform: process.platform,
      version: this.status.info?.version,
    });
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.setProgressBar(2);
      this.mainWindow.setClosable(true);
      this.mainWindow.setSkipTaskbar(true);
      this.mainWindow.blur();
      this.mainWindow.hide();
    }
    setQuitting(true, 'update-install');
    if (this.autoUpdater) {
      this.autoUpdater.quitAndInstall();
      return;
    }
    logger.warn('[Updater] quitAndInstall ignored because updater is not loaded');
  }

  /**
   * Start a countdown that auto-installs the downloaded update.
   * Sends `update:auto-install-countdown` events to the renderer each second.
   */
  private startAutoInstallCountdown(): void {
    this.clearAutoInstallTimer();
    this.autoInstallCountdown = AppUpdater.AUTO_INSTALL_DELAY_SECONDS;
    this.sendToRenderer('update:auto-install-countdown', { seconds: this.autoInstallCountdown });

    this.autoInstallTimer = setInterval(() => {
      this.autoInstallCountdown--;
      this.sendToRenderer('update:auto-install-countdown', { seconds: this.autoInstallCountdown });

      if (this.autoInstallCountdown <= 0) {
        this.clearAutoInstallTimer();
        this.quitAndInstall();
      }
    }, 1000);
  }

  cancelAutoInstall(): void {
    this.clearAutoInstallTimer();
    this.sendToRenderer('update:auto-install-countdown', { seconds: -1, cancelled: true });
  }

  private clearAutoInstallTimer(): void {
    if (this.autoInstallTimer) {
      clearInterval(this.autoInstallTimer);
      this.autoInstallTimer = null;
    }
  }

  /**
   * Set update channel (stable, beta, dev)
   */
  setChannel(channel: 'stable' | 'beta' | 'dev'): void {
    this.preferredChannel = channel;
    if (this.autoUpdater) {
      this.autoUpdater.channel = channel;
    }
  }

  /**
   * Set auto-download preference
   */
  setAutoDownload(enable: boolean): void {
    this.preferredAutoDownload = enable;
    if (this.autoUpdater) {
      this.autoUpdater.autoDownload = enable;
    }
  }

  /**
   * Get current version
   */
  getCurrentVersion(): string {
    return app?.getVersion?.() ?? 'dev';
  }
}

/**
 * Register IPC handlers for update operations
 */
export function registerUpdateHandlers(
  updater: AppUpdater,
  mainWindow: BrowserWindow
): void {
  updater.setMainWindow(mainWindow);

  // Get current update status
  ipcMain.handle('update:status', () => {
    return updater.getStatus();
  });

  // Get current version
  ipcMain.handle('update:version', () => {
    return updater.getCurrentVersion();
  });

  // Check for updates – always return final status so the renderer
  // never gets stuck in 'checking' waiting for a push event.
  ipcMain.handle('update:check', async () => {
    try {
      await updater.checkForUpdates();
      return { success: true, status: updater.getStatus() };
    } catch (error) {
      return { success: false, error: String(error), status: updater.getStatus() };
    }
  });

  // Download update
  ipcMain.handle('update:download', async (_, payload?: { autoInstallAfterDownload?: boolean }) => {
    const autoInstallAfterDownload = payload?.autoInstallAfterDownload === true;
    try {
      await updater.downloadUpdate(autoInstallAfterDownload);
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  // Install update and restart
  ipcMain.handle('update:install', () => {
    updater.quitAndInstall();
    return { success: true };
  });

  // Set update channel
  ipcMain.handle('update:setChannel', (_, channel: 'stable' | 'beta' | 'dev') => {
    updater.setChannel(channel);
    return { success: true };
  });

  // Set auto-download preference
  ipcMain.handle('update:setAutoDownload', (_, enable: boolean) => {
    updater.setAutoDownload(enable);
    return { success: true };
  });

  // Cancel pending auto-install countdown
  ipcMain.handle('update:cancelAutoInstall', () => {
    updater.cancelAutoInstall();
    return { success: true };
  });

}

// Export singleton instance
export const appUpdater = new AppUpdater();
