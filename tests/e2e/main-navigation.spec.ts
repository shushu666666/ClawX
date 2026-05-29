import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  closeElectronApp,
  closeSettingsHub,
  expect,
  getStableWindow,
  openChannelsFromSettings,
  openSettingsHub,
  test,
} from './fixtures/electron';

async function navigateToHash(page: Page, hashPath: string, testId: string) {
  await page.evaluate((targetHash) => {
    window.location.hash = targetHash;
  }, `#${hashPath}`);
  await expect(page.getByTestId(testId)).toBeVisible();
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

type TestOpenClawConfig = {
  agents?: {
    defaults?: Record<string, unknown>;
    list?: Array<Record<string, unknown>>;
  };
};

async function createRole(page: Page, homeDir: string, name: string): Promise<Locator> {
  const candidateHomeDirs = await page.evaluate(async (fallbackHomeDir) => {
    const response = await window.electron.ipcRenderer.invoke('hostapi:fetch', {
      path: '/api/app/startup-security-check',
      method: 'GET',
    }) as { data?: { json?: { fileAccessPaths?: string[] } } };
    return [
      fallbackHomeDir,
      ...(response.data?.json?.fileAccessPaths ?? []),
    ].filter((pathValue, index, allPaths) => (
      pathValue.includes('clawx-e2e-') && allPaths.indexOf(pathValue) === index
    ));
  }, homeDir);
  for (const candidateHomeDir of candidateHomeDirs) {
    const openClawDir = join(candidateHomeDir, '.openclaw');
    const configPath = join(openClawDir, 'openclaw.json');
    await mkdir(openClawDir, { recursive: true });

    const config = await readFile(configPath, 'utf8')
      .then((raw) => JSON.parse(raw) as TestOpenClawConfig)
      .catch(() => ({} as TestOpenClawConfig));
    const agents = config.agents ?? {};
    const list = Array.isArray(agents.list) ? agents.list : [];
    if (!list.some((agent) => agent.id === 'main')) {
      list.unshift({
        id: 'main',
        name: 'Main Role',
        default: true,
        workspace: '~/.openclaw/workspace',
        agentDir: '~/.openclaw/agents/main/agent',
      });
    }

    const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'role';
    let roleId = baseId;
    for (let index = 2; list.some((agent) => agent.id === roleId); index += 1) {
      roleId = `${baseId}-${index}`;
    }
    list.push({
      id: roleId,
      name,
      workspace: `~/.openclaw/workspace-${roleId}`,
      agentDir: `~/.openclaw/agents/${roleId}/agent`,
    });

    await writeFile(configPath, JSON.stringify({
      ...config,
      agents: {
        ...agents,
        list,
      },
    }, null, 2));
  }
  await page.getByTestId('agents-refresh-button').click();

  const card = getAgentCard(page, name);
  await expect(card).toHaveCount(1);
  return card;
}

function getAgentCard(page: Page, name: string): Locator {
  return page.getByTestId('agent-overview-card').filter({ hasText: name });
}

async function ensureTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  const html = page.locator('html');
  const className = await html.getAttribute('class');
  if (className?.split(/\s+/).includes(theme)) return;

  if (!await page.getByTestId('settings-hub-menu-theme').isVisible().catch(() => false)) {
    await openSettingsHub(page);
  }
  await page.getByTestId('settings-hub-menu-theme').click({ force: true });
  await expect(html).toHaveClass(new RegExp(theme));
}

async function dismissSkillsGuideIfVisible(page: Page): Promise<void> {
  const overlay = page.getByTestId('app-guide-overlay');
  if (await overlay.isVisible().catch(() => false)) {
    await page.getByTestId('app-guide-skip').click({ force: true });
    await expect(overlay).toHaveCount(0);
  }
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
      await expect(page.getByTestId('chat-toolbar-reading')).toHaveCount(0);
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

  test('shows roles as a four-column card grid on wide screens and keeps details in the modal', async ({ launchElectronApp, homeDir }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);
      await page.setViewportSize({ width: 1440, height: 900 });

      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();
      await expect(page.getByTestId('agents-card-grid')).toBeVisible();

      const cards = page.getByTestId('agent-overview-card');
      const grid = page.getByTestId('agents-card-grid');
      let expectedCount = await cards.count();

      for (const name of ['Ops Role', 'Finance Role', 'Support Role']) {
        expectedCount += 1;
        await createRole(page, homeDir, name);
        await expect(cards).toHaveCount(expectedCount);
      }

      const firstRow = await Promise.all(
        Array.from({ length: 4 }, async (_, index) => await cards.nth(index).boundingBox()),
      );
      const gridBox = await grid.boundingBox();

      expect(firstRow.every(Boolean)).toBe(true);
      expect(gridBox).not.toBeNull();
      const yPositions = firstRow.map((box) => box!.y);
      const maxY = Math.max(...yPositions);
      const minY = Math.min(...yPositions);
      expect(maxY - minY).toBeLessThan(8);
      if (gridBox) {
        expect(minY - gridBox.y).toBeGreaterThan(4);
      }

      await page.getByTestId('agent-overview-card').first().hover();
      await page.getByTestId('agent-open-settings-button').first().click();
      await expect(page.getByTestId('agent-model-summary-card')).toBeVisible();
    } finally {
      await closeElectronApp(app);
    }
  });

  test('saves role settings once from the settings footer', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);
      const roleName = `Main Role ${Date.now()}`;

      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();

      const roleCard = page.getByTestId('agent-overview-card').first();
      await roleCard.hover();
      const settingsButton = roleCard.getByTestId('agent-open-settings-button');
      await expect(settingsButton).toBeVisible();
      await settingsButton.click({ force: true });

      await page.locator('#agent-settings-name').fill(roleName);
      await page.getByTestId('agent-model-summary-card').click();
      await expect(page.getByTestId('agent-model-dialog')).toBeVisible();
      await expect(page.getByTestId('agent-model-save-button')).toHaveCount(0);
      await page.getByTestId('agent-model-done-button').click();
      await expect(page.getByTestId('agent-model-dialog')).toHaveCount(0);
      await page.getByTestId('agent-settings-save-button').click();
      await expect(page.getByTestId('agent-settings-dialog')).toHaveCount(0);

      const firstCard = page.getByTestId('agent-overview-card').first();
      await expect(firstCard).toContainText(roleName);
    } finally {
      await closeElectronApp(app);
    }
  });

  test('keeps the skills page readable after switching to dark theme', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({ skipSetup: true });

    try {
      const page = await getStableWindow(app);

      await expect(page.getByTestId('main-layout')).toBeVisible();

      await openSettingsHub(page);

      const sidebarLogo = page.getByTestId('sidebar-brand-logo');

      await ensureTheme(page, 'light');
      await page.getByTestId('settings-hub-menu-settings').click();
      const aboutLogo = page.getByTestId('settings-about-logo');
      await expect(page.locator('html')).toHaveClass(/light/);
      await expect(sidebarLogo).toHaveAttribute('src', /logo-whale-dark/);
      await expect(sidebarLogo).toHaveCSS('height', '22.5px');
      await expect(aboutLogo).toHaveAttribute('src', /logo-whale-dark/);
      await expect(aboutLogo).toHaveCSS('height', '22.5px');

      const aboutHeading = page.getByTestId('settings-about-heading');
      const headingBox = await aboutHeading.boundingBox();
      const logoBox = await aboutLogo.boundingBox();

      expect(headingBox).not.toBeNull();
      expect(logoBox).not.toBeNull();
      if (headingBox && logoBox) {
        expect(logoBox.x).toBeGreaterThan(headingBox.x + headingBox.width - 8);
        expect(Math.abs(logoBox.y - headingBox.y)).toBeLessThan(24);
      }

      await page.getByTestId('sidebar-nav-skills').click();
      await expect(page.getByTestId('skills-page')).toBeVisible();
      await dismissSkillsGuideIfVisible(page);
      await expect(page.getByTestId('skills-search-input')).toBeVisible();
      await expect(page.getByTestId('skills-create-button')).toHaveCount(0);
      await expect(page.getByTestId('skills-discover-button')).toBeVisible();
      await openSettingsHub(page);
      await page.getByTestId('settings-hub-menu-settings').click();
      await expect(page.getByTestId('settings-page')).toBeVisible();

      await ensureTheme(page, 'dark');
      await page.getByTestId('settings-hub-menu-settings').click();
      await expect(page.locator('html')).toHaveClass(/dark/);
      await expect(sidebarLogo).toHaveAttribute('src', /logo-whale-light/);
      await expect(aboutLogo).toHaveAttribute('src', /logo-whale-light/);
      await closeSettingsHub(page);

      await openSettingsHub(page);
      await page.getByTestId('settings-hub-menu-dashboard').click();
      await expect(page.getByTestId('dashboard-page')).toBeVisible();
      await expect(page.getByTestId('dashboard-page-title')).toBeVisible();
      await expect(page.getByTestId('dashboard-refresh-button')).toHaveCount(0);

      await page.getByTestId('sidebar-nav-agents').click();
      await expect(page.getByTestId('agents-page')).toBeVisible();
      await expect(page.getByTestId('agents-refresh-button')).toHaveCSS('color', 'rgb(255, 255, 255)');

      await openChannelsFromSettings(page);
      await expect(page.getByTestId('channels-refresh-button')).toHaveCSS('color', 'rgb(255, 255, 255)');

      await page.getByTestId('sidebar-nav-cron').click();
      await expect(page.getByTestId('cron-page')).toBeVisible();
      await expect(page.getByTestId('cron-refresh-button')).toHaveCSS('color', 'rgb(242, 245, 247)');

      await page.getByTestId('sidebar-nav-skills').click();
      await expect(page.getByTestId('skills-page')).toBeVisible();
      await dismissSkillsGuideIfVisible(page);
      await expect(page.getByTestId('skills-search-input')).toBeVisible();
      await expect(page.getByTestId('skills-create-button')).toHaveCount(0);
      await expect(page.getByTestId('skills-discover-button')).toBeVisible();
      await expect(page.getByTestId('skills-search-input')).toBeVisible();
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
