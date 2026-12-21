import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		let n = 0;
		window.__langappFakeAi = {
			async complete() {
				throw new Error('unused');
			},
			async *stream() {
				n++;
				const text = n === 1 ? 'Hola, ¿de qué quieres hablar?' : 'Muy bien. ¿Y tú?';
				for (const word of text.split(' ')) yield `${word} `;
			}
		} as never;
	});
});

test('Talk: custom chat, reply, reload keeps history, delete', async ({ page }) => {
	await page.goto('/talk');
	await page.getByLabel('What do you want to practice?').fill('ordering food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();

	await expect(page).toHaveURL(/\/talk\/chat\?id=/);
	await expect(page.locator('.bubble.assistant').first()).toContainText(
		'Hola, ¿de qué quieres hablar?'
	);
	await expect(page.getByTestId('send')).toBeVisible();

	await page.getByLabel('Your message').fill('Quiero una pizza');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.user')).toHaveText('Quiero una pizza');
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Muy bien. ¿Y tú?');
	// The streamed bubble shows before the reply is saved; Send comes back once it is.
	await expect(page.getByTestId('send')).toBeVisible();

	await page.reload();
	await expect(page.locator('.bubble')).toHaveCount(3);
	await expect(page.locator('.bubble.user')).toHaveText('Quiero una pizza');

	await page.goto('/talk/history');
	await expect(page.getByTestId('history')).toContainText('ordering food');
	await page.getByRole('button', { name: /^Delete ordering food/ }).click();
	await expect(page.getByText('No conversations yet.')).toBeVisible();
});

test('Talk: options without material are disabled, no key shows a link', async ({ page }) => {
	await page.addInitScript(() => {
		delete (window as { __langappFakeAi?: unknown }).__langappFakeAi;
	});
	await page.goto('/talk');
	await expect(page.getByRole('button', { name: 'Talk about my last class' })).toBeDisabled();
	await expect(page.getByText('No notes yet.')).toBeVisible();
	await page.getByLabel('What do you want to practice?').fill('travel');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByTestId('error')).toContainText(
		'Add your Claude API key in Settings first'
	);
	await expect(page.getByRole('link', { name: 'Open Settings' })).toBeVisible();
});

test('Talk: finish shows summary, add a word, it appears in Cards, reopen shows summary', async ({
	page
}) => {
	await page.addInitScript(() => {
		const prev = window.__langappFakeAi as unknown as Record<string, unknown>;
		window.__langappFakeAi = {
			...prev,
			async complete() {
				return {
					mistakes: [
						{ wrong: 'Soy cansado', right: 'Estoy cansado', explanation: 'Temporary state' }
					],
					new_words: [{ front: 'la pizza', back: 'pizza', example: 'Quiero una pizza.' }],
					next_steps: ['Practise ser vs estar']
				};
			}
		} as never;
	});
	await page.goto('/talk');
	await page.getByLabel('What do you want to practice?').fill('dinner');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.bubble.assistant').first()).toContainText('Hola');
	await page.getByLabel('Your message').fill('Soy cansado');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Muy bien');

	await page.getByTestId('finish').click();
	const summary = page.getByTestId('summary');
	await expect(summary).toContainText('Estoy cansado');
	await expect(summary).toContainText('Practise ser vs estar');
	await expect(page.getByTestId('send')).toHaveCount(0);
	await expect(page.getByLabel('Add word 1')).toBeChecked();
	await page.getByRole('button', { name: /Add 1 word as cards/ }).click();
	await expect(page.getByTestId('added')).toContainText('Added 1 card');

	await page.reload();
	await expect(page.getByTestId('summary')).toContainText('Estoy cansado');
	await expect(page.getByLabel('Add word 1')).toBeDisabled();
	await expect(page.getByText('already in cards')).toBeVisible();

	await page.goto('/cards');
	await expect(page.getByRole('link', { name: /la pizza/ })).toContainText('pizza');
});

test('Talk: check-in from Today, Back returns to Today, History keeps one chat', async ({
	page
}) => {
	await page.goto('/');
	await page.getByTestId('checkin-row').click();
	await expect(page).toHaveURL(/\/talk\/chat\?id=/);
	await expect(page.locator('.bubble.assistant').first()).toContainText(
		'Hola, ¿de qué quieres hablar?'
	);

	await page.goBack();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByTestId('checkin-row')).toBeVisible();

	await page.goto('/talk/history');
	await expect(page.getByTestId('history').locator('li')).toHaveCount(1);
});
