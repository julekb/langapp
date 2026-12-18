import { expect, test } from '@playwright/test';

test('database keeps cards after a reload', async ({ page }) => {
	await page.goto('/dev/db');
	await expect(page.getByTestId('storage')).toHaveText('Saved on this device.');
	const before = Number(await page.getByTestId('count').textContent());
	await page.getByRole('button', { name: 'Add test card' }).click();
	await expect(page.getByTestId('count')).toHaveText(String(before + 1));

	await page.reload();
	await expect(page.getByTestId('count')).toHaveText(String(before + 1));
});
