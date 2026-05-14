import type { Page } from '@playwright/test';
import {
  closeElectronApp,
  closeSettingsHub,
  expect,
  getStableWindow,
  openSettingsHub,
  test,
} from './fixtures/electron';

async function navigateToHash(page: Page, hashPath: string, testId: string) {
  await page.evaluate((targetHash) => {
    window.location.hash = targetHash;
  }, `#${hashPath}`);
  await expect(page.getByTestId(testId)).toBeVisible();
}

async function ensureTheme(page: Page, theme: 'light' | 'dark') {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await page.locator('html').evaluate((element, expected) => element.classList.contains(expected), theme)) {
      return;
    }
    if (!await page.getByTestId('settings-hub-menu-theme').isVisible().catch(() => false)) {
      await openSettingsHub(page);
    }
    await page.getByTestId('settings-hub-menu-theme').click({ force: true });
    await page.waitForTimeout(150);
  }
  await expect(page.locator('html')).toHaveClass(new RegExp(theme));
}

async function measureChatTopInsetPx(page: Page): Promise<number | null> {
  return await page.evaluate(() => {
    const topInset = document.querySelector('[data-testid="chat-scroll-top-inset"]') as HTMLElement | null;
    if (topInset) return topInset.getBoundingClientRect().height;

    const scrollContainer = document.querySelector('[data-testid="chat-scroll-container"]') as HTMLElement | null;
    if (!scrollContainer) return null;
    const paddingTop = Number.parseFloat(window.getComputedStyle(scrollContainer).paddingTop);
    return Number.isFinite(paddingTop) ? paddingTop : null;
  });
}

test.describe('Deep AI Worker main navigation baseline', () => {
  test('keeps the chat toolbar core controls visible with setup bypassed', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);
      await page.setViewportSize({ width: 1440, height: 900 });

      await expect(page.getByTestId('main-layout')).toBeVisible();
      await expect(page.getByTestId('sidebar-top-header')).toBeVisible();
      const chatToolbarHeader = page.getByTestId('chat-toolbar-header');
      await expect(chatToolbarHeader).toBeVisible();
      await expect(chatToolbarHeader).toHaveAttribute('data-chat-toolbar-chrome', /^(on|off)$/);
      await page.setViewportSize({ width: 2200, height: 900 });
      await expect(chatToolbarHeader).toHaveAttribute('data-chat-toolbar-chrome', 'off');
      await expect.poll(async () => await measureChatTopInsetPx(page), { timeout: 10_000 }).toBe(76);
      await page.setViewportSize({ width: 1180, height: 900 });
      await expect(chatToolbarHeader).toHaveAttribute('data-chat-toolbar-chrome', 'on');
      await expect.poll(async () => await measureChatTopInsetPx(page), { timeout: 10_000 }).toBe(76);
      await expect(page.getByTestId('chat-toolbar-controls')).toBeVisible();
      await expect(page.getByTestId('chat-refresh-button')).toBeVisible();
      await expect(page.getByTestId('chat-thinking-toggle')).toBeVisible();
      await expect(page.getByTestId('chat-toolbar-current-agent')).toContainText('Main Role');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('renders the core route pages through direct navigation', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);
      await expect(page.getByTestId('main-layout')).toBeVisible();

      await navigateToHash(page, '/models', 'models-page');
      await expect(page.getByTestId('models-page-title')).toBeVisible();

      await navigateToHash(page, '/agents', 'agents-page');
      await expect(page.getByTestId('sidebar-nav-agents')).toContainText('岗位');
      await expect(page.getByRole('heading', { name: '岗位' })).toBeVisible();
      await expect(page.getByTestId('agents-card-grid')).toBeVisible();

      await navigateToHash(page, '/channels', 'channels-page');
      await expect(page.getByTestId('channels-page-title')).toBeVisible();

      await navigateToHash(page, '/skills', 'skills-page');
      await expect(page.getByTestId('skills-page-title')).toBeVisible();
      await expect(page.getByTestId('skills-search-input')).toBeVisible();

      await openSettingsHub(page);
      await page.getByTestId('settings-hub-menu-settings').click({ force: true });
      await expect(page.getByTestId('settings-page')).toBeVisible();
      await expect(page.getByTestId('settings-page-title')).toHaveCSS('font-size', '30px');
      await expect(page.getByTestId('settings-page-subtitle')).toHaveCSS('font-size', '14px');
    } finally {
      await closeElectronApp(app);
    }
  });

  test('keeps the Windows title bar maximize control readable in both themes', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);
      const platform = await page.evaluate(() => window.electron?.platform ?? null);
      test.skip(platform !== 'win32', 'Custom title bar controls only render on Windows');

      const maximizeButton = page.getByTestId('titlebar-maximize-button');

      await expect(page.getByTestId('main-layout')).toBeVisible();
      await expect(maximizeButton).toBeVisible();
      await expect(maximizeButton).toHaveClass(/hover:bg-\[#ebf1fb\]/);
      await expect(maximizeButton).toHaveClass(/dark:hover:bg-white\/\[0\.08\]/);

      await openSettingsHub(page);
      await ensureTheme(page, 'light');
      await closeSettingsHub(page);
      await expect(maximizeButton).toHaveCSS('color', 'rgb(92, 106, 127)');

      await openSettingsHub(page);
      await ensureTheme(page, 'dark');
      await closeSettingsHub(page);
      await expect(maximizeButton).toHaveCSS('color', 'rgb(201, 212, 227)');
    } finally {
      await closeElectronApp(app);
    }
  });
});
