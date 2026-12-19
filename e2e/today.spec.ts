import { expect, test } from '@playwright/test';

test('Today shows the queue count, links to settings, and Done after review', async ({ page }) => {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');

	await page.goto('/');
	await expect(page.getByTestId('flashcards-sub')).toContainText('3 cards');
	await expect(page.getByTestId('writing-row')).toHaveAttribute('href', /\/write$/);
	await expect(page.getByRole('heading', { name: 'From your notes' })).toHaveCount(0);
	await expect(page.getByTestId('conversation-row')).toContainText('Coming soon');
	await expect(page.getByRole('link', { name: /Spanish · A1/ })).toHaveAttribute(
		'href',
		/\/settings$/
	);

	await page.getByRole('link', { name: 'Continue' }).click();
	await expect(page).toHaveURL(/\/review$/);
	for (let i = 1; i <= 3; i++) {
		await expect(page.getByTestId('progress')).toHaveText(`${i} of 3`);
		await page.keyboard.press('Space');
		await expect(page.getByTestId('back')).toBeVisible();
		await page.keyboard.press('4');
	}
	await expect(page.getByTestId('finished')).toBeVisible();

	await page.getByRole('link', { name: 'Back to Today' }).click();
	await expect(page.getByTestId('flashcards-sub')).toContainText('Done');
	await expect(page.getByTestId('flashcards-row')).toHaveAttribute('data-done', 'true');
	await expect(page.getByRole('link', { name: 'Continue' })).toHaveCount(0);
});

const noteResult = {
	title: 'Clase del 16 de diciembre',
	words: [{ front: 'la casa', back: 'the house', part_of_speech: 'noun', example: 'Mi casa.' }],
	topics: [
		{ name: 'Ser vs estar', summary: 'Ser for identity.', examples: ['Soy alto.'] },
		{ name: 'Subjuntivo', summary: 'Wishes.', examples: ['Quiero que vengas.'] }
	]
};

test('Writing row opens Write, and the notes block links topics to Write', async ({ page }) => {
	await page.addInitScript((r) => {
		window.__langappFakeAi = { complete: async () => r as never };
	}, noteResult);

	// Seed a note with two topics through the import flow.
	await page.goto('/notes/import');
	await page.getByLabel('Notes').fill('la casa. Ser vs estar.');
	await page.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByLabel('Include topic 1')).toBeChecked();
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page).toHaveURL(/\/notes$/);

	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'From your notes' })).toBeVisible();
	await expect(page.getByTestId('note-title')).toHaveText('Clase del 16 de diciembre');
	const topicLinks = page.getByTestId('note-topic');
	await expect(topicLinks).toHaveCount(2);
	const subjuntivo = page.getByRole('link', { name: 'Subjuntivo' });
	const href = await subjuntivo.getAttribute('href');
	expect(href).toMatch(/\/write\?topic=.+/);

	await subjuntivo.click();
	await expect(page).toHaveURL(/\/write\?topic=/);
	const topicId = new URL(page.url()).searchParams.get('topic');
	await expect(page.getByLabel('Topic (optional)')).toHaveValue(topicId ?? '');

	await page.goto('/');
	await page.getByTestId('writing-row').click();
	await expect(page).toHaveURL(/\/write$/);
	await expect(page.getByRole('heading', { name: 'Write' })).toBeVisible();
});
