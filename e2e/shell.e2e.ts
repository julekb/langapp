import { expect, test } from '@playwright/test';

test('shows the tab bar and navigates between tabs', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
	const nav = page.getByRole('navigation', { name: 'Main' });
	for (const name of ['Today', 'Cards', 'Write', 'Talk']) {
		await expect(nav.getByRole('link', { name })).toBeVisible();
	}
	await nav.getByRole('link', { name: 'Talk' }).click();
	await expect(page.getByRole('heading', { name: 'Talk' })).toBeVisible();
	await expect(page.getByText('Coming soon.')).toBeVisible();
});

test('serves a web manifest', async ({ request }) => {
	const res = await request.get('/manifest.webmanifest');
	expect(res.ok()).toBe(true);
	const manifest = (await res.json()) as { display: string; theme_color: string };
	expect(manifest.display).toBe('standalone');
	expect(manifest.theme_color).toBe('#ffffff');
});

test('opens offline after the first visit', async ({ page, context }) => {
	await page.goto('/');
	await page.evaluate(() => navigator.serviceWorker.ready);
	await page.reload(); // let the active worker take control
	await context.setOffline(true);
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
});
