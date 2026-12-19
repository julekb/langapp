import { expect, test } from '@playwright/test';

test('settings persist across reloads', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

	const perDay = page.getByLabel('New cards per day');
	await expect(perDay).toHaveValue('20');
	await perDay.fill('15');
	await perDay.blur();
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();
	await page.getByLabel('Level').selectOption('B1');
	await expect(page.getByText('Saved', { exact: true })).toBeVisible();

	await page.reload();
	await expect(page.getByLabel('New cards per day')).toHaveValue('15');
	await expect(page.getByLabel('Level')).toHaveValue('B1');
});

test('Google section asks for a client ID only, with no folder picker', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Google' })).toBeVisible();
	await expect(page.getByText('Paste your Google client ID to connect.')).toBeVisible();
	await expect(page.getByLabel('Client ID')).toBeVisible();
	await expect(page.getByText('API key')).toHaveCount(0);
	await expect(page.getByTestId('drive-folder')).toHaveText('Created when you connect');
	await expect(page.getByRole('button', { name: /choose folder/i })).toHaveCount(0);
});
