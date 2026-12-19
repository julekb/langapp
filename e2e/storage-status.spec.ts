import { expect, test } from '@playwright/test';

test('Settings shows where data is stored and the Drive backup', async ({ page }) => {
	await page.goto('/settings');
	const rows = page.getByTestId('storage-status');
	await expect(rows).toBeVisible({ timeout: 20_000 });
	await expect(page.getByTestId('storage-where')).toHaveText('On this device');
	await expect(page.getByTestId('storage-drive')).toHaveText('Drive not connected');
});

test('Today warns when Drive has not synced for days', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByTestId('storage-status')).toBeVisible({ timeout: 20_000 });
	// Pretend Google was connected and the last sync was 4 days ago.
	await page.evaluate(() => localStorage.setItem('langapp.google.connected', '1'));
	await page.goto('/dev/db');
	await page.getByRole('button', { name: 'Last sync 4 days ago' }).click();
	await expect(page.getByTestId('old-sync-done')).toBeVisible();
	await page.goto('/');
	await expect(page.getByTestId('storage-warning')).toContainText('4 days ago');
	await page.goto('/settings');
	await expect(page.getByTestId('storage-drive')).toHaveText('Synced 4 days ago');
});

test('iPhone Safari shows the Home Screen nudge until Not now', async ({ browser }) => {
	const context = await browser.newContext({
		userAgent:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
	});
	const page = await context.newPage();
	await page.goto('/');
	await expect(page.getByTestId('home-screen-nudge')).toBeVisible({ timeout: 20_000 });
	await page.getByRole('button', { name: 'Not now' }).click();
	await expect(page.getByTestId('home-screen-nudge')).toHaveCount(0);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
	await expect(page.getByTestId('home-screen-nudge')).toHaveCount(0);
	await context.close();
});
