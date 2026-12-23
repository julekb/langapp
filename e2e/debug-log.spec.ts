import { expect, test } from '@playwright/test';

test('debug log records errors and can be copied', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await page.goto('/');
	// Wait until the app has started and is listening for errors.
	await page.waitForFunction(() =>
		localStorage.getItem('langapp.debugLog')?.includes('App started')
	);
	await page.evaluate(() => {
		setTimeout(() => {
			throw new Error('test crash sk-ant-secret123');
		});
	});
	await page.waitForFunction(() =>
		localStorage.getItem('langapp.debugLog')?.includes('test crash')
	);
	await page.goto('/settings');
	await page.getByRole('link', { name: 'Debug log' }).click();

	const log = page.getByTestId('debug-log');
	await expect(log).toContainText('test crash');
	await expect(log).toContainText('/settings/debug');
	await expect(log).not.toContainText('secret123');

	await page.getByRole('button', { name: 'Copy log' }).click();
	await expect(page.getByRole('status')).toContainText('Copied');
	const text = await page.evaluate(() => navigator.clipboard.readText());
	expect(text).toContain('langapp debug log');
	expect(text).toContain('test crash');

	// Opening the database is logged late: wait for it, or it lands in the cleared log.
	await page.waitForFunction(() => {
		const saved = localStorage.getItem('langapp.debugLog') ?? '';
		return saved.lastIndexOf('Opened:') > saved.lastIndexOf('App started');
	});
	await page.getByRole('button', { name: 'Clear' }).click();
	await expect(log.locator('li')).toHaveCount(0);
});
