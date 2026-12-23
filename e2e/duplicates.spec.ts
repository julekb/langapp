import { expect, test, type Page } from '@playwright/test';

async function add(page: Page, front: string, back: string) {
	await page.getByRole('button', { name: 'Add words' }).click();
	await page.getByRole('link', { name: /New card/ }).click();
	await page.getByLabel('Front').fill(front);
	await page.getByLabel('Back').fill(back);
	await page.getByRole('button', { name: 'Save' }).click();
	const again = page.getByRole('button', { name: 'Add anyway' });
	await expect(again.or(page.getByRole('heading', { name: 'Cards' }))).toBeVisible();
	if (await again.isVisible()) await again.click();
	await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();
}

const cardRows = (page: Page) => page.getByRole('listitem');

test('Claude finds duplicates; pick, remove, undo, and dismiss a group for good', async ({
	page
}) => {
	await page.addInitScript(() => {
		window.__langappFakeAi = {
			// Sent in this order: la casa / casa, coche / el coche, perro.
			complete: async () =>
				({
					groups: [
						{ cards: [1, 2], keep: 1, reason: 'Same noun, one without the article' },
						{ cards: [3, 4], keep: 3, reason: 'Same car' }
					]
				}) as never
		} as never;
	});
	await page.goto('/cards');
	await add(page, 'casa', 'house');
	await expect(page.getByRole('link', { name: 'Find duplicates' })).toHaveCount(0);
	await add(page, 'la casa', 'the house');
	await add(page, 'coche', 'car');
	await add(page, 'el coche', 'the car');
	await add(page, 'perro', 'dog');

	await page.getByRole('link', { name: 'Find duplicates' }).click();
	await page.getByRole('button', { name: 'Check 5 cards' }).click();
	const casa = page.getByRole('group', { name: /Same noun/ });
	const coche = page.getByRole('group', { name: 'Same car' });
	await expect(casa.getByRole('radio')).toHaveCount(2);
	await expect(page.getByRole('button', { name: 'Remove 2 cards' })).toBeVisible();

	await coche.getByRole('button', { name: 'Not duplicates, keep all' }).click();
	await expect(coche.getByText('Remove')).toHaveCount(0);
	await casa.getByRole('radio', { name: /la casa/ }).check();
	await page.getByRole('button', { name: 'Remove 1 card' }).click();
	await expect(page.getByText('Removed 1 card.')).toBeVisible();

	await page.getByRole('button', { name: 'Undo' }).click();
	await page.getByRole('button', { name: 'Remove 1 card' }).click();
	await page.getByRole('link', { name: 'Done' }).click();
	await expect(cardRows(page)).toHaveCount(4);
	await expect(cardRows(page).filter({ hasText: 'the house' })).toHaveCount(1);
	await expect(cardRows(page).filter({ hasText: 'casa' })).toHaveCount(1);
});

test('without an API key, cards with the same front are still found', async ({ page }) => {
	await page.goto('/cards');
	await add(page, 'sol', 'sun');
	await add(page, 'Sol', 'the sun');
	await page.getByRole('link', { name: 'Find duplicates' }).click();
	await page.getByRole('button', { name: 'Check 2 cards' }).click();
	await expect(page.getByRole('alert')).toContainText('API key');
	await expect(page.getByRole('link', { name: 'Open Settings' })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Same front' })).toBeVisible();

	// "Not duplicates" is remembered.
	await page.getByRole('button', { name: 'Not duplicates, keep all' }).click();
	await page.getByRole('button', { name: 'Check again' }).click();
	await expect(page.getByText('No cards have the same front.')).toBeVisible();
});
