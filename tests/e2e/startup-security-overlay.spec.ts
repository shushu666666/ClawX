import type { ElectronApplication, Page } from '@playwright/test';
import { closeElectronApp, expect, getStableWindow, test } from './fixtures/electron';

async function getStartupSecurityWindow(app: ElectronApplication): Promise<Page> {
  const existing = app.windows().find((candidate) => candidate.url().includes('#/startup-security'));
  if (existing) {
    return existing;
  }

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const page = await app.waitForEvent('window', { timeout: Math.min(2_000, deadline - Date.now()) }).catch(() => null);
    if (page?.url().includes('#/startup-security')) {
      return page;
    }
    const candidate = app.windows().find((windowPage) => windowPage.url().includes('#/startup-security'));
    if (candidate) {
      return candidate;
    }
  }

  throw new Error('Startup security window did not open');
}

test.describe('Startup security self-check', () => {
  test('shows the startup security overlay without exec permission checks', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });
    const startupSecurityWindowPromise = getStartupSecurityWindow(app);

    try {
      const securityWindow = await startupSecurityWindowPromise;
      await expect(securityWindow.getByTestId('startup-security-overlay')).toBeVisible();
      const securityWindowSize = await securityWindow.evaluate(() => ({
        width: window.innerWidth,
        height: window.innerHeight,
      }));
      expect(securityWindowSize.width).toBe(320);
      expect(securityWindowSize.height).toBeGreaterThanOrEqual(220);
      await expect(securityWindow.getByTestId('startup-security-card')).toHaveCSS('width', '258px');
      const cardMetrics = await securityWindow.getByTestId('startup-security-card').evaluate((element) => {
        const style = window.getComputedStyle(element);
        return {
          height: Math.round(element.getBoundingClientRect().height),
          clientHeight: element.clientHeight,
          paddingBottom: style.paddingBottom,
          paddingTop: style.paddingTop,
          scrollHeight: element.scrollHeight,
        };
      });
      expect(cardMetrics.paddingTop).toBe('22px');
      expect(cardMetrics.paddingBottom).toBe(cardMetrics.paddingTop);
      expect(cardMetrics.height).toBeGreaterThan(190);
      expect(cardMetrics.height).toBeLessThan(236);
      expect(cardMetrics.scrollHeight).toBeLessThanOrEqual(cardMetrics.clientHeight);
      await expect(securityWindow.getByTestId('startup-security-check-list')).toHaveCSS('gap', '5px');
      await expect(securityWindow.getByText('执行权限检测')).toHaveCount(0);
      await expect(securityWindow.getByText('执行权限较高')).toHaveCount(0);
      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible();
    } finally {
      await closeElectronApp(app);
    }
  });

  test('keeps only failed checks after a partial startup security failure', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({
      skipSetup: true,
      extraEnv: {
        CLAWX_STARTUP_SECURITY_SIMULATE: 'partial-fail',
      },
    });
    const startupSecurityWindowPromise = getStartupSecurityWindow(app);

    try {
      const securityWindow = await startupSecurityWindowPromise;
      await expect(securityWindow.getByTestId('startup-security-overlay')).toBeVisible();
      await expect(securityWindow.getByText('安全沙箱异常')).toBeVisible();
      await expect(securityWindow.getByText('本地连接异常')).toBeVisible();
      await expect(securityWindow.getByText('Host API 必须仅监听本机地址，并拒绝未授权请求')).toBeVisible();
      await expect(securityWindow.getByText('应用隔离保护')).toHaveCount(0);
      await expect(securityWindow.getByText('通信通道保护')).toHaveCount(0);
      await expect(securityWindow.getByText('外部链接保护')).toHaveCount(0);
      await expect(securityWindow.getByText('文件访问保护')).toHaveCount(0);
      await expect(securityWindow.getByText('日志保护检测')).toHaveCount(0);
    } finally {
      await closeElectronApp(app);
    }
  });
});
