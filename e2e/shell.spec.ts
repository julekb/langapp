import { expect, test } from '@playwright/test';

test('shell shows the four tabs and navigates', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
	const nav = page.getByRole('navigation', { name: 'Main' });
	for (const name of ['Today', 'Cards', 'Write', 'Talk']) {
		await expect(nav.getByRole('link', { name })).toBeVisible();
	}
	await nav.getByRole('link', { name: 'Talk' }).click();
	await expect(page.getByRole('heading', { name: 'Talk' })).toBeVisible();
});
