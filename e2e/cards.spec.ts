import { expect, test } from '@playwright/test';

test('add, edit, search and delete a card; it survives a reload', async ({ page }) => {
	await page.goto('/cards');
	await expect(page.getByTestId('review-button')).toBeVisible();

	// Add
	await page.getByRole('link', { name: 'Add card' }).click();
	await page.getByLabel('Front').fill('la casa');
	await page.getByLabel('Back').fill('the house');
	await page.getByLabel('Tags').fill('clase 16 dic, sustantivos');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('link', { name: /la casa/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /la casa/ })).toContainText('New');

	// Required fields
	await page.getByRole('link', { name: 'Add card' }).click();
	await page.getByLabel('Front').fill('solo');
	await page.getByLabel('Back').fill('   ');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('alert')).toHaveText('Front and back are required.');
	await page.getByRole('link', { name: 'Cards', exact: true }).first().click();
	await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();

	// Reload keeps it
	await page.reload();
	await expect(page.getByRole('link', { name: /la casa/ })).toBeVisible();
	await expect(page.getByTestId('review-button')).toContainText('1 due');

	// Edit
	await page.getByRole('link', { name: /la casa/ }).click();
	await page.getByLabel('Back').fill('the home');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('link', { name: /the home/ })).toBeVisible();

	// Search and tag filter
	await page.getByLabel('Search cards').fill('zzz');
	await expect(page.getByText('No cards match.')).toBeVisible();
	await page.getByLabel('Search cards').fill('HOME');
	await expect(page.getByRole('link', { name: /la casa/ })).toBeVisible();
	await page.getByLabel('Search cards').fill('');
	await page.getByLabel('Filter by tag').selectOption('sustantivos');
	await expect(page.getByRole('link', { name: /la casa/ })).toBeVisible();
	await page.getByLabel('Filter by tag').selectOption('');

	// Delete with undo
	await page.getByRole('button', { name: 'Delete la casa' }).click();
	await expect(page.getByRole('link', { name: /la casa/ })).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByRole('link', { name: /la casa/ })).toBeVisible();

	// Delete for good, survives reload
	await page.getByRole('button', { name: 'Delete la casa' }).click();
	await page.reload();
	await expect(page.getByText('No cards yet. Add your first card.')).toBeVisible();
});

test('adding a word again asks first; editing is never blocked', async ({ page }) => {
	const add = async (front: string) => {
		await page.getByRole('link', { name: 'Add card' }).click();
		await page.getByLabel('Front').fill(front);
		await page.getByLabel('Back').fill('the house');
		await page.getByRole('button', { name: 'Save' }).click();
	};
	const rows = page.getByRole('link', { name: /la casa/i });

	await page.goto('/cards');
	await add('la casa');
	await expect(rows).toHaveCount(1);

	await add('  La   Casa ');
	await expect(page.getByRole('alert')).toHaveText('You already have this card');
	await page.getByRole('button', { name: 'Add anyway' }).click();
	await expect(rows).toHaveCount(2);

	await rows.first().click();
	await page.getByLabel('Back').fill('the home');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();
	await expect(page.getByRole('link', { name: /the home/ })).toBeVisible();
});
