import { expect, test, type Page } from '@playwright/test';

async function reviewAll(page: Page, count: number) {
	for (let i = 1; i <= count; i++) {
		await expect(page.getByTestId('progress')).toHaveText(`${i} of ${count}`);
		await page.keyboard.press('Space');
		await expect(page.getByTestId('back')).toBeVisible();
		await page.keyboard.press('4');
	}
	await expect(page.getByTestId('finished')).toBeVisible();
}

test('Today shows the queue count, links to settings, and Reviews done after review', async ({
	page
}) => {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');

	await page.goto('/');
	const next = page.getByTestId('next-up');
	await expect(next.getByRole('heading', { name: '3 cards to review' })).toBeVisible();
	await expect(next).toContainText('About 1 min');
	await expect(page.getByTestId('words-total')).toHaveText('3');
	await expect(page.getByTestId('words-added')).toHaveText('3');
	await expect(page.getByTestId('words-new')).toHaveText('3');
	await expect(
		page.getByText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/)
	).toHaveCount(0);
	await expect(page.getByTestId('writing-row')).toHaveAttribute('href', /\/write$/);
	await expect(page.getByTestId('writing-row')).toContainText('Short exercise with corrections');
	await expect(page.getByRole('heading', { name: 'From your last class' })).toHaveCount(0);
	await expect(page.getByTestId('conversation-row')).toHaveAttribute('href', /\/talk$/);
	await expect(page.getByTestId('conversation-row')).toContainText('Practice speaking');
	await expect(page.getByRole('link', { name: /Spanish · A1/ })).toHaveAttribute(
		'href',
		/\/settings$/
	);

	await page.getByRole('link', { name: 'Start review' }).click();
	await expect(page).toHaveURL(/\/review$/);
	await reviewAll(page, 3);

	await page.getByRole('link', { name: 'Back to Today' }).click();
	await expect(next.getByRole('heading', { name: 'Reviews done' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Start review' })).toHaveCount(0);
	await expect(page.getByTestId('words-known')).toHaveText('3');
	await expect(page.getByTestId('words-new')).toHaveText('0');

	// Nothing to continue, so the next step is writing.
	await next.getByRole('link', { name: 'Start writing' }).click();
	await expect(page).toHaveURL(/\/write$/);
});

test('With no cards, Today asks for the first words and never says done', async ({ page }) => {
	await page.goto('/');
	const next = page.getByTestId('next-up');
	await expect(next.getByRole('heading', { name: 'Add your first words' })).toBeVisible();
	await expect(next.getByRole('link', { name: 'Import notes' })).toHaveAttribute(
		'href',
		/\/notes\/import$/
	);
	await expect(page.getByText(/done/i)).toHaveCount(0);
	await expect(page.getByTestId('words-card')).toHaveCount(0);

	await next.getByRole('link', { name: 'Add a card' }).click();
	await expect(page).toHaveURL(/\/cards\/edit$/);
});

test('Today shows the last writing result and continues the open conversation', async ({
	page
}) => {
	await page.addInitScript(() => {
		window.__langappFakeAi = {
			async complete(req: { task: string }) {
				if (req.task === 'writingExercise') return { prompt: 'Write about your day.' };
				const mistake = { wrong: 'Yo es', right: 'Yo soy', explanation: 'ser' };
				return { corrected: 'Yo soy.', ok: false, mistakes: [mistake, mistake], tip: 'ser' };
			},
			async *stream() {
				yield 'Hola.';
			}
		} as never;
	});

	await page.goto('/write');
	await page.getByTestId('new-exercise').click();
	await page.getByTestId('answer').fill('Yo es.');
	await page.getByTestId('check').click();
	await expect(page.getByTestId('correction')).toBeVisible();

	await page.goto('/talk');
	await page.getByLabel('What do you want to talk about?').fill('Ordering food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.bubble.assistant').first()).toContainText('Hola.');
	await page.getByLabel('Your message').fill('Quiero una pizza');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.assistant')).toHaveCount(2);
	await expect(page.getByTestId('finish')).toBeEnabled();
	const chatUrl = page.url();

	await page.goto('/');
	await expect(page.getByTestId('writing-row')).toContainText('Last time: 2 mistakes');
	const row = page.getByTestId('conversation-row');
	await expect(row).toContainText('Continue “Ordering food”');
	await row.click();
	await expect(page).toHaveURL(chatUrl);
});

const noteResult = {
	title: 'Clase del 16 de diciembre',
	words: [{ front: 'la casa', back: 'the house', part_of_speech: 'noun', example: 'Mi casa.' }],
	topics: [
		{ name: 'Ser vs estar', summary: 'Ser for identity.', examples: ['Soy alto.'] },
		{ name: 'Subjuntivo', summary: 'Wishes.', examples: ['Quiero que vengas.'] }
	]
};

/** Saves a note with two topics through the import flow. */
async function importNote(page: Page) {
	await page.addInitScript((r) => {
		window.__langappFakeAi = { complete: async () => r as never };
	}, noteResult);
	await page.goto('/notes/import');
	await page.getByLabel('Notes').fill('la casa. Ser vs estar.');
	await page.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByLabel('Include topic 1')).toBeChecked();
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page).toHaveURL(/\/notes$/);
}

test('Writing row opens Write, and a topic chip opens a sheet to write or talk about it', async ({
	page
}) => {
	await importNote(page);

	await page.goto('/');
	await expect(page.getByRole('heading', { name: 'From your last class' })).toBeVisible();
	await expect(page.getByTestId('note-topic')).toHaveCount(2);

	const chip = page.getByRole('button', { name: 'Subjuntivo' });
	const sheet = page.getByRole('dialog', { name: 'Subjuntivo' });
	await chip.click();
	await expect(sheet.getByRole('link', { name: /Talk about it/ })).toHaveAttribute(
		'href',
		/\/talk\?topic=.+/
	);
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);

	await chip.click();
	const writeLink = sheet.getByRole('link', { name: /Write about it/ });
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

test('Talk about it opens Talk with that topic preselected', async ({ page }) => {
	await importNote(page);

	await page.goto('/');
	await page.getByRole('button', { name: 'Subjuntivo' }).click();
	await page.getByRole('link', { name: /Talk about it/ }).click();
	await expect(page).toHaveURL(/\/talk\?topic=/);
	const topicId = new URL(page.url()).searchParams.get('topic');
	// The grammar sheet is open with that topic first, and one tap starts it.
	const first = page.getByRole('dialog', { name: 'Which topic?' }).locator('.row').first();
	await expect(first).toContainText('Subjuntivo');
	expect(topicId).toBeTruthy();
	await first.click();
	await expect(page).toHaveURL(/\/talk\/chat\?id=/);
	await expect(page.getByRole('heading', { name: 'Grammar: Subjuntivo' })).toBeVisible();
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

		// A chat without a message from the learner is not offered to continue.
		await page.goto('/');
		await expect(page.getByTestId('conversation-row')).toContainText('Practice speaking');
		await expect(page.getByTestId('conversation-row')).toHaveAttribute('href', /\/talk$/);
	});
});
