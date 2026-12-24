import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const count = async (page: import('@playwright/test').Page) => {
	await page.goto('/dev/db');
	await expect(page.getByTestId('storage')).toHaveText('Saved on this device.');
	return Number(await page.getByTestId('count').textContent());
};

test('imports pasted cards, skips duplicates and keeps them after reload', async ({ page }) => {
	const before = await count(page);
	await page.goto('/import');
	const paste = 'front,back\nniño,boy\n"hola, amigo",hello\nsolo,\n';
	await page.getByLabel('Or paste text').fill(paste);
	await expect(page.getByTestId('preview-summary')).toContainText('2 will be added');
	await expect(page.getByTestId('preview-summary')).toContainText('1 skipped with a missing');
	await page.getByRole('button', { name: 'Add 2 cards' }).click();
	await expect(page.getByTestId('import-done')).toHaveText('Added 2 cards.');

	await page.getByLabel('Or paste text').fill('niño\tboy\ngato\tcat\n');
	await expect(page.getByTestId('preview-summary')).toContainText('1 will be added');
	await expect(page.getByTestId('preview-summary')).toContainText('1 skipped as duplicates');

	expect(await count(page)).toBe(before + 2);
});

test('cards download as CSV, and there is no backup to download or restore', async ({ page }) => {
	await page.goto('/import');
	await page.getByLabel('Or paste text').fill('niño,boy\n');
	await page.getByRole('button', { name: 'Add 1 card' }).click();
	await expect(page.getByTestId('import-done')).toBeVisible();

	await page.goto('/settings/data');
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download cards as CSV' }).click();
	const file = await (await download).path();
	expect(readFileSync(file, 'utf8')).toContain('niño,boy');
	await expect(page.getByText(/backup/i)).toHaveCount(0);
});
