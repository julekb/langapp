import { expect, test } from '@playwright/test';

test('Today shows the queue count, links to settings, and Done after review', async ({ page }) => {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');

	await page.goto('/');
	await expect(page.getByTestId('flashcards-sub')).toContainText('3 cards');
	await expect(page.getByTestId('words-total')).toHaveText('3');
	await expect(page.getByTestId('words-new')).toHaveText('3');
	await expect(
		page.getByText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/)
	).toHaveCount(0);
	await expect(page.getByTestId('writing-row')).toHaveAttribute('href', /\/write$/);
	await expect(page.getByRole('heading', { name: 'From your notes' })).toHaveCount(0);
	await expect(page.getByTestId('conversation-row')).toHaveAttribute('href', /\/talk$/);
	await expect(page.getByTestId('conversation-sub')).toHaveText('Practice speaking');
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
	await expect(page.getByTestId('words-known')).toHaveText('3');
	await expect(page.getByTestId('words-new')).toHaveText('0');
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

test('Writing row opens Write, and the notes block links topics to Write and Talk', async ({
	page
}) => {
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
	const topicRows = page.getByTestId('note-topic');
	await expect(topicRows).toHaveCount(2);
	await expect(page.getByRole('link', { name: 'Talk about Subjuntivo' })).toHaveAttribute(
		'href',
		/\/talk\?topic=.+/
	);

	const writeLink = page.getByRole('link', { name: 'Write about Subjuntivo' });
	expect(await writeLink.getAttribute('href')).toMatch(/\/write\?topic=.+/);
	await writeLink.click();
	await expect(page).toHaveURL(/\/write\?topic=/);
	const topicId = new URL(page.url()).searchParams.get('topic');
	await expect(page.getByLabel('Topic (optional)')).toHaveValue(topicId ?? '');

	await page.goto('/');
	await page.getByTestId('writing-row').click();
	await expect(page).toHaveURL(/\/write$/);
	await expect(page.getByRole('heading', { name: 'Write' })).toBeVisible();
});

test('Talk link on a note topic opens Talk with that topic preselected', async ({ page }) => {
	await page.addInitScript((r) => {
		window.__langappFakeAi = { complete: async () => r as never };
	}, noteResult);

	await page.goto('/notes/import');
	await page.getByLabel('Notes').fill('la casa. Ser vs estar.');
	await page.getByRole('button', { name: 'Import' }).click();
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page).toHaveURL(/\/notes$/);

	await page.goto('/');
	await page.getByRole('link', { name: 'Talk about Subjuntivo' }).click();
	await expect(page).toHaveURL(/\/talk\?topic=/);
	const topicId = new URL(page.url()).searchParams.get('topic');
	await expect(page.getByLabel('Grammar topic')).toHaveValue(topicId ?? '');
});

test.describe('Conversation and check-in', () => {
	test.beforeEach(async ({ page }) => {
		await page.addInitScript(() => {
			let n = 0;
			window.__langappFakeAi = {
				async complete() {
					throw new Error('unused');
				},
				async *stream() {
					n++;
					const text = n === 1 ? 'Hola, ¿qué tal?' : 'Muy bien.';
					for (const word of text.split(' ')) yield `${word} `;
				}
			} as never;
		});
	});

	test('Conversation row opens Talk, and the Check-in link starts a check-in', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByTestId('checkin-row')).toHaveAttribute('href', /\/talk\?kind=checkin$/);

		await page.getByTestId('conversation-row').click();
		await expect(page).toHaveURL(/\/talk$/);
		await expect(page.getByRole('heading', { name: 'Talk' })).toBeVisible();

		await page.goto('/');
		await page.getByTestId('checkin-row').click();
		await expect(page).toHaveURL(/\/talk\/chat\?id=/);
		await expect(page.locator('.bubble.assistant').first()).toContainText('Hola, ¿qué tal?');

		await page.goto('/');
		await expect(page.getByTestId('conversation-sub')).toHaveText('1 conversation');
	});
});
