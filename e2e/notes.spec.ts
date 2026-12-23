import { expect, test } from '@playwright/test';

const result = {
	title: 'Clase del 16 de diciembre',
	words: [
		{ front: 'la casa', back: 'the house', part_of_speech: 'noun', example: 'Mi casa es grande.' },
		{ front: 'el perro', back: 'the dog', part_of_speech: 'noun', example: 'El perro corre.' }
	],
	topics: [
		{
			name: 'Ser vs estar',
			summary: 'Ser for identity, estar for state.',
			examples: ['Soy alto.', 'Estoy cansado.']
		}
	]
};

test('import notes with the fake AI, review, approve and see the note', async ({ page }) => {
	await page.addInitScript((r) => {
		window.__langappFakeAi = {
			complete: async (options) => {
				window.name = options.system;
				return r as never;
			}
		};
	}, result);

	// An existing card makes "la casa" a duplicate.
	await page.goto('/cards');
	await page.getByRole('button', { name: 'Add words' }).click();
	await page.getByRole('link', { name: /New card/ }).click();
	await page.getByLabel('Front').fill('La Casa');
	await page.getByLabel('Back').fill('house');
	await page.getByRole('button', { name: 'Save' }).click();

	await page.getByRole('button', { name: 'Add words' }).click();
	await page.getByRole('link', { name: /From class notes/ }).click();
	await expect(page.getByRole('heading', { name: 'Import notes' })).toBeVisible();
	await page.getByLabel('Notes').fill('la casa, el perro. Ser vs estar.');
	await page.getByLabel('Instructions for Claude').fill('Only everyday words');
	await page.getByRole('button', { name: 'Import' }).click();

	// Review
	await expect(page.getByText('already in cards')).toBeVisible();
	expect(await page.evaluate(() => window.name)).toContain('Only everyday words');
	await expect(page.getByLabel('Include word 1')).not.toBeChecked();
	await expect(page.getByLabel('Include word 2')).toBeChecked();
	await expect(page.getByLabel('Include topic 1')).toBeChecked();
	await page.getByLabel('Back 2').fill('the big dog');
	await page.getByRole('button', { name: 'Approve' }).click();

	// Notes list
	await expect(page.getByRole('heading', { name: 'Notes' })).toBeVisible();
	const noteLink = page.getByRole('link', { name: /Clase del 16 de diciembre/ });
	await expect(noteLink).toContainText('1 topic');
	await noteLink.click();
	await expect(page.getByRole('heading', { name: 'Ser vs estar' })).toBeVisible();

	// The approved card exists with the edit
	await page.goto('/cards');
	await expect(page.getByRole('button', { name: /el perro/ })).toContainText('the big dog');
});

test('shows the AI error message', async ({ page }) => {
	await page.goto('/notes/import');
	await page.getByLabel('Notes').fill('hola');
	await page.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('alert')).toContainText('API key');
});

test('an invalid Google Doc link shows an error without fetching', async ({ page }) => {
	await page.goto('/notes/import');
	await page.getByLabel('Google Doc link (optional)').fill('https://example.com/not-a-doc');
	await page.getByRole('button', { name: 'Fetch doc' }).click();
	await expect(page.getByRole('alert')).toContainText('not a Google Doc link');
});
