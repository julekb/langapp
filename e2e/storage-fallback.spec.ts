import { expect, test, type Page } from '@playwright/test';

async function addCard(page: Page, front: string, back: string) {
	await page.goto('/cards');
	// Opening the database can wait for another tab's lock for a few seconds.
	await expect(page.getByRole('list').or(page.getByText(/No cards yet/))).toBeVisible({
		timeout: 20_000
	});
	await page.getByRole('button', { name: 'Add words' }).click();
	await page.getByRole('link', { name: /New card/ }).click();
	await page.getByLabel('Front').fill(front);
	await page.getByLabel('Back').fill(back);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('button', { name: new RegExp(front) })).toBeVisible({
		timeout: 20_000
	});
}

const log = (page: Page) => page.evaluate(() => localStorage.getItem('langapp.debugLog') ?? '');

test('falls back to the IndexedDB copy when OPFS is locked, then merges back', async ({
	context
}) => {
	const first = await context.newPage();
	await addCard(first, 'el perro', 'the dog');
	// Let the IndexedDB copy catch up.
	await expect.poll(() => log(first), { timeout: 10_000 }).toContain('Opened: opfs');
	await first.waitForTimeout(2500);

	// The first tab still holds the OPFS lock, so this one runs from the copy.
	const second = await context.newPage();
	await second.goto('/cards');
	// It first waits for the other tab's lock (a few seconds), then falls back.
	await expect(second.getByRole('button', { name: /el perro/ })).toBeVisible({ timeout: 20_000 });
	await expect.poll(() => log(second), { timeout: 10_000 }).toContain('using the IndexedDB copy');
	await addCard(second, 'el gato', 'the cat');
	await second.waitForTimeout(2500);

	// With the lock free, OPFS opens again and gets the change made meanwhile.
	await first.close();
	await second.reload();
	await second.goto('/cards');
	await expect(second.getByRole('button', { name: /el gato/ })).toBeVisible();
	await expect(second.getByRole('button', { name: /el perro/ })).toBeVisible();
	await expect
		.poll(() => log(second), { timeout: 10_000 })
		.toContain('saved while OPFS was unavailable');
});
