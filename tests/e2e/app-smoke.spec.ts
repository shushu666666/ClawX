import { expect, test } from './fixtures/electron';

test.describe('Deep AI Worker Electron smoke flows', () => {
  test('shows the setup wizard on a fresh profile', async ({ page }) => {
    await expect(page.getByTestId('setup-page')).toBeVisible();
    await expect(page.getByTestId('setup-welcome-step')).toBeVisible();
    await expect(page.getByTestId('setup-next-button')).toBeVisible();
    await expect(page.getByTestId('setup-skip-button')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'English' })).toBeVisible();
    await expect(page.getByRole('button', { name: '\u4e2d\u6587' })).toBeVisible();
  });
});
