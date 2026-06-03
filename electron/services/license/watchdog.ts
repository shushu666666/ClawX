import { logger } from '../../utils/logger';
import { assertLicenseActive, isLicenseEnforcementEnabled } from './guard';
import { getLicenseStatus } from './service';
import { syncRevocationList } from './revocation';

export type LicenseWatchdogCallbacks = {
  onLicenseLost?: (reason: string) => void | Promise<void>;
};

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;

let timer: NodeJS.Timeout | null = null;
let lastKnownActive = false;
let callbacks: LicenseWatchdogCallbacks = {};

export function configureLicenseWatchdog(next: LicenseWatchdogCallbacks): void {
  callbacks = next;
}

export function startLicenseWatchdog(intervalMs = DEFAULT_INTERVAL_MS): void {
  if (!isLicenseEnforcementEnabled()) {
    return;
  }
  stopLicenseWatchdog();
  void runWatchdogTick(true);
  timer = setInterval(() => {
    void runWatchdogTick(false);
  }, intervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
  logger.info(`[license-watchdog] started intervalMs=${intervalMs}`);
}

export function stopLicenseWatchdog(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

async function runWatchdogTick(isStartup: boolean): Promise<void> {
  try {
    await syncRevocationList().catch((error) => {
      logger.warn('[license-watchdog] revocation sync skipped:', error);
    });
    const state = await getLicenseStatus({ updateLastVerifiedAt: true });
    const isActive = state.status === 'active';

    if (!isStartup && lastKnownActive && !isActive) {
      logger.warn(`[license-watchdog] license lost status=${state.status}`);
      await callbacks.onLicenseLost?.(state.message || state.status);
    }

    lastKnownActive = isActive;
    if (isStartup && isActive) {
      await assertLicenseActive('core').catch(() => {
        lastKnownActive = false;
      });
    }
  } catch (error) {
    logger.error('[license-watchdog] tick failed:', error);
  }
}
