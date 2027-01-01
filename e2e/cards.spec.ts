import { expect, test, type Page } from '@playwright/test';

async function openNewCard(page: Page) {
	await page.getByRole('button', { name: 'Add words' }).click();
	await page.getByRole('link', { name: /New card/ }).click();
}

async function add(page: Page, front: string, back: string, tags = '', example = '') {
	await openNewCard(page);
	await page.getByLabel('Front').fill(front);
	await page.getByLabel('Back').fill(back);
	await page.getByLabel('Tags').fill(tags);
	await page.getByLabel('Example').fill(example);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();
}

const rowOf = (page: Page, name: RegExp) =>
	page.getByRole('listitem').getByRole('button', { name });

test('add, edit, search and delete a card; it survives a reload', async ({ page }) => {
	await page.goto('/cards');
	await expect(page.getByText('No cards yet. Add your first card.')).toBeVisible();
	// Nothing to review, so no button.
	await expect(page.getByTestId('review-button')).toHaveCount(0);

	// Add
	const casa = rowOf(page, /la casa/);
	await add(page, 'la casa', 'the house', 'clase 16 dic, sustantivos', 'Mi casa es grande.');
	await expect(casa).toContainText('New');

	// Required fields
	await openNewCard(page);
	await page.getByLabel('Front').fill('solo');
	await page.getByLabel('Back').fill('   ');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('alert')).toHaveText('Front and back are required.');
	await page.getByRole('link', { name: 'Cards', exact: true }).first().click();
	await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();

	// Reload keeps it
	await page.reload();
	await expect(casa).toBeVisible();
	await expect(page.getByTestId('review-button')).toHaveText('Review 2 cards');
	await expect(page.getByLabel('Search cards')).toHaveAttribute('placeholder', 'Search 1 card');

	// The sheet shows the card; Edit opens the form
	await casa.click();
	const sheet = page.getByRole('dialog', { name: 'la casa' });
	await expect(sheet).toContainText('the house');
	await expect(sheet).toContainText('Mi casa es grande.');
	await sheet.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Back').fill('the home');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(rowOf(page, /the home/)).toBeVisible();

	// Search and tag filter
	await page.getByLabel('Search cards').fill('zzz');
	await expect(page.getByText('No cards match.')).toBeVisible();
	await page.getByLabel('Search cards').fill('HOME');
	await expect(casa).toBeVisible();
	await page.getByLabel('Search cards').fill('');
	await page.getByRole('button', { name: 'Tag' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'sustantivos' }).click();
	await expect(casa).toBeVisible();
	await page.getByRole('button', { name: 'Clear tag sustantivos' }).click();
	await expect(page.getByRole('button', { name: 'Tag' })).toBeVisible();

	// Delete with undo
	await casa.click();
	await page.getByRole('button', { name: 'Delete card' }).click();
	await expect(casa).toHaveCount(0);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(casa).toBeVisible();

	// Delete for good, survives reload
	await casa.click();
	await page.getByRole('button', { name: 'Delete card' }).click();
	await expect(casa).toHaveCount(0);
	await page.reload();
	await expect(page.getByText('No cards yet. Add your first card.')).toBeVisible();
});

test('filters by Due, New and tag, and keeps them after opening a card', async ({ page }) => {
	// Newest first, and no shuffle: la casa is asked first.
	await page.addInitScript(() => {
		Math.random = () => 0.999;
	});
	await page.goto('/cards');
	await add(page, 'correr', 'to run', 'verbos');
	await add(page, 'la casa', 'the house', 'sustantivos');

	// Review one card: it gets a later date, so it is neither due nor new.
	await page.getByTestId('review-button').click();
	await page.getByRole('button', { name: 'Spanish to English' }).click();
	await expect(page.getByTestId('progress')).toHaveText('1 of 2');
	await page.keyboard.press('Space');
	await expect(page.getByTestId('back')).toBeVisible();
	await page.keyboard.press('4');
	await expect(page.getByTestId('progress')).toHaveText('2 of 2');
	await page.goto('/cards');

	await expect(rowOf(page, /la casa/)).toContainText(/In \d+/);
	await expect(page.getByTestId('review-button')).toHaveText('Review 1 card');
	await page.getByRole('button', { name: 'New', exact: true }).click();
	await expect(rowOf(page, /correr/)).toBeVisible();
	await expect(rowOf(page, /la casa/)).toHaveCount(0);
	// A new card is not a due card.
	await page.getByRole('button', { name: 'Due', exact: true }).click();
	await expect(page.getByText('No cards match.')).toBeVisible();

	await page.getByRole('button', { name: 'New', exact: true }).click();
	await page.getByRole('button', { name: 'Tag' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'verbos' }).click();
	await page.getByLabel('Search cards').fill('cor');

	await rowOf(page, /correr/).click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByRole('link', { name: 'Cards', exact: true }).first().click();

	await expect(page.getByLabel('Search cards')).toHaveValue('cor');
	await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveAttribute(
		'aria-pressed',
		'true'
	);
	await expect(page.getByRole('button', { name: 'Clear tag verbos' })).toBeVisible();
	await expect(rowOf(page, /correr/)).toBeVisible();

	// All clears the filters.
	await page.getByLabel('Search cards').fill('');
	await page.getByRole('button', { name: 'All', exact: true }).click();
	await expect(rowOf(page, /la casa/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Tag' })).toBeVisible();
});

test('the add sheet leads to every way of adding words and to the notes', async ({ page }) => {
	await page.goto('/cards');
	for (const [name, url] of [
		[/New card/, /\/cards\/edit$/],
		[/From class notes/, /\/notes\/import$/],
		[/From a file/, /\/import$/],
		[/Your notes/, /\/notes$/]
	]) {
		await page.getByRole('button', { name: 'Add words' }).click();
		await page.getByRole('dialog', { name: 'Add words' }).getByRole('link', { name }).click();
		await expect(page).toHaveURL(url);
		await page.goBack();
		await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	}
});

test('the review button does not cover the last card', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await page.goto('/cards');
	for (let i = 1; i <= 8; i++) await add(page, `palabra ${i}`, `word ${i}`);
	await expect(page.getByRole('listitem')).toHaveCount(8);

	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	const last = await page.getByRole('listitem').last().boundingBox();
	const button = await page.getByTestId('review-button').boundingBox();
	expect(last!.y + last!.height).toBeLessThanOrEqual(button!.y);
});

test('adding a word again asks first; editing is never blocked', async ({ page }) => {
	const addWord = async (front: string) => {
		await openNewCard(page);
		await page.getByLabel('Front').fill(front);
		await page.getByLabel('Back').fill('the house');
		await page.getByRole('button', { name: 'Save' }).click();
	};
	const rows = rowOf(page, /la casa/i);

	await page.goto('/cards');
	await addWord('la casa');
	await expect(rows).toHaveCount(1);

	await addWord('  La   Casa ');
	await expect(page.getByRole('alert')).toHaveText('You already have this card');
	await page.getByRole('button', { name: 'Add anyway' }).click();
	await expect(rows).toHaveCount(2);

	await rows.first().click();
	await page.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Back').fill('the home');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('heading', { name: 'Cards' })).toBeVisible();
	await expect(rowOf(page, /the home/)).toBeVisible();
});
