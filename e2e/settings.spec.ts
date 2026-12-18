import { expect, test } from '@playwright/test';

test('settings persist across reloads', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

	const perDay = page.getByLabel('New cards per day');
	await expect(perDay).toHaveValue('20');
	await perDay.fill('15');
	await perDay.blur();
	await expect(page.getByRole('status')).toHaveText('Saved');
	await page.getByLabel('Level').selectOption('B1');
	await expect(page.getByRole('status')).toHaveText('Saved');

	await page.reload();
	await expect(page.getByLabel('New cards per day')).toHaveValue('15');
	await expect(page.getByLabel('Level')).toHaveValue('B1');
});

test('Google section explains when sign-in is not configured', async ({ page }) => {
	await page.goto('/settings');
	await expect(page.getByRole('heading', { name: 'Google' })).toBeVisible();
	await expect(page.getByText('Google sign-in is not set up in this build.')).toBeVisible();
});
