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
	await page.getByLabel('What do you want to talk about?').fill('ordering food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();

	await expect(page).toHaveURL(/\/talk\/chat\?id=/);
	await expect(page.locator('.bubble.assistant').first()).toContainText(
		'Hola, ¿de qué quieres hablar?'
	);
	// The chat uses the whole screen, and Finish is on once the opening is saved.
	await expect(page.getByRole('navigation')).toHaveCount(0);
	await expect(page.getByTestId('finish')).toBeEnabled();

	await page.getByLabel('Your message').fill('Quiero una pizza');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.user')).toHaveText('Quiero una pizza');
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Muy bien. ¿Y tú?');
	// The streamed bubble shows before the reply is saved; Finish comes back once it is.
	await expect(page.getByTestId('finish')).toBeEnabled();
	await expect(page.getByTestId('stop')).toHaveCount(0);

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
	await expect(page.getByRole('button', { name: /Use your due words/ })).toBeDisabled();
	await expect(page.getByText('No words are due')).toBeVisible();
	await expect(page.getByRole('link', { name: /Your last class/ })).toHaveAttribute(
		'href',
		/\/notes\/import$/
	);
	await expect(page.getByRole('link', { name: /Your last class/ })).toContainText(
		'Import your class notes first'
	);
	await expect(page.getByTestId('continue')).toHaveCount(0);
	await page.getByLabel('What do you want to talk about?').fill('travel');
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
	await page.getByLabel('What do you want to talk about?').fill('dinner');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.bubble.assistant').first()).toContainText('Hola');
	await page.getByLabel('Your message').fill('Soy cansado');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Muy bien');

	await page.getByTestId('finish').click();
	const summary = page.getByTestId('summary');
	await expect(summary).toContainText('Estoy cansado');
	await expect(summary).toContainText('Practise ser vs estar');
	await expect(summary).toContainText('1 mistake');
	await expect(summary).toContainText('1 new word');
	await expect(page.getByLabel('Your message')).toHaveCount(0);
	await expect(page.getByTestId('send')).toHaveCount(0);
	await expect(page.getByTestId('finish')).toHaveCount(0);
	await expect(page.getByLabel('Add word 1')).toBeChecked();
	const chatUrl = page.url();

	// The chat can be read again behind the sheet.
	await page.getByRole('button', { name: 'Close' }).click();
	await expect(summary).toHaveCount(0);
	await expect(page.getByLabel('Your message')).toHaveCount(0);
	await page.getByRole('button', { name: 'Show summary' }).click();
	await page.getByRole('button', { name: 'Add word and finish' }).click();
	await expect(page).toHaveURL(/\/$/);

	await page.goto(chatUrl);
	await expect(page.getByTestId('summary')).toContainText('Estoy cansado');
	await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
	await expect(page.getByLabel('Add word 1')).toBeDisabled();
	await expect(page.getByText('already in cards')).toBeVisible();

	await page.goto('/cards');
	await expect(page.getByRole('button', { name: /la pizza/ })).toContainText('pizza');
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

test('Talk: ideas start in one tap, the open chat can be continued', async ({ page }) => {
	// Seed cards and a class note through the import flow.
	await page.addInitScript(() => {
		const fake = window.__langappFakeAi as unknown as Record<string, unknown>;
		window.__langappFakeAi = {
			...fake,
			async complete() {
				return {
					title: 'Clase del 16 de diciembre',
					words: [{ front: 'la casa', back: 'the house', part_of_speech: 'noun', example: '' }],
					topics: [{ name: 'Ser vs estar', summary: 'Ser for identity.', examples: [] }]
				};
			}
		} as never;
	});
	await page.goto('/notes/import');
	await page.getByLabel('Notes').fill('la casa. Ser vs estar.');
	await page.getByRole('button', { name: 'Import' }).click();
	await page.getByRole('button', { name: 'Approve' }).click();
	await expect(page).toHaveURL(/\/notes$/);

	await page.goto('/talk');
	const ideas = page.getByTestId('ideas');
	await expect(ideas.locator('.title')).toHaveText([
		'Use your due words',
		'Your last class',
		'Practice grammar',
		'Words from a class',
		'Check-in'
	]);
	await expect(ideas).toContainText('1 word, the tutor works it in');
	await expect(ideas).toContainText('Clase del 16 de diciembre');

	// Both sheets list what was imported; Close leaves the page as it was.
	await ideas.getByRole('button', { name: /Practice grammar/ }).click();
	const topics = page.getByRole('dialog', { name: 'Which topic?' });
	await expect(topics.getByRole('button', { name: 'Ser vs estar' })).toBeVisible();
	await topics.getByRole('button', { name: 'Close' }).click();
	await expect(topics).toBeHidden();
	await ideas.getByRole('button', { name: /Words from a class/ }).click();
	await page
		.getByRole('dialog', { name: 'Which class?' })
		.getByRole('button', { name: 'Clase del 16 de diciembre' })
		.click();
	await expect(page).toHaveURL(/\/talk\/chat\?id=/);
	await expect(page.getByRole('heading', { name: /^Vocab: Clase/ })).toBeVisible();

	// Enter in the field starts a conversation; one with a message can be continued.
	await page.goto('/talk');
	await page.getByLabel('What do you want to talk about?').fill('ordering food');
	await page.getByLabel('What do you want to talk about?').press('Enter');
	await expect(page.locator('.bubble.assistant').first()).toContainText('Hola');
	await page.getByLabel('Your message').fill('Quiero una pizza');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Muy bien');
	await expect(page.getByTestId('finish')).toBeEnabled();

	await page.goto('/talk');
	const row = page.getByTestId('continue').getByRole('link', { name: /ordering food/ });
	await expect(row).toContainText('Today · 3 messages');
	await row.click();
	await expect(page.locator('.bubble')).toHaveCount(3);
});

test('Talk: a correction shows under the message and its marks never show', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { __langappFakeAi: unknown; __next: () => boolean };
		let n = 0;
		let release: (() => void) | null = null;
		// False while the reply is not paused yet.
		w.__next = () => {
			if (!release) return false;
			release();
			release = null;
			return true;
		};
		const pause = () => new Promise<void>((r) => (release = r));
		w.__langappFakeAi = {
			async complete() {
				throw new Error('unused');
			},
			async *stream() {
				if (n++ === 0) {
					yield 'Hola, ¿qué quieres pedir?';
					return;
				}
				yield '[[yo quiere => yo';
				await pause();
				yield ' quiero]]\n¡Muy bien!';
				await pause();
				yield ' ¿Y para beber?';
			}
		};
	});
	const next = () =>
		page.waitForFunction(() => (window as unknown as { __next: () => boolean }).__next());
	await page.goto('/talk');
	await page.getByLabel('What do you want to talk about?').fill('ordering food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByTestId('finish')).toBeEnabled();
	await page.getByLabel('Your message').fill('Yo quiere una pizza');
	await page.getByLabel('Your message').press('Enter');

	// Half a mark has arrived: nothing of it shows, and the round button is Stop.
	await expect(page.getByTestId('streaming')).toHaveText('...');
	await expect(page.getByTestId('correction')).toHaveCount(0);
	await expect(page.getByTestId('stop')).toBeVisible();
	await expect(page.getByTestId('finish')).toBeDisabled();
	await next();
	await expect(page.getByTestId('streaming')).toHaveText('¡Muy bien!');
	await expect(page.getByTestId('correction')).toHaveText('yo quiere yo quiero');
	await next();
	await expect(page.getByTestId('finish')).toBeEnabled();

	const check = async () => {
		await expect(page.getByTestId('log').locator('p')).toHaveText([
			'Hola, ¿qué quieres pedir?',
			'Yo quiere una pizza',
			'yo quiere yo quiero',
			'¡Muy bien! ¿Y para beber?'
		]);
		await expect(page.getByTestId('correction').locator('del')).toHaveText('yo quiere');
		await expect(page.getByTestId('correction').locator('ins')).toHaveText('yo quiero');
	};
	await check();
	await page.reload();
	await check();
});

test('Talk: Stop keeps the part of the reply that arrived', async ({ page }) => {
	await page.addInitScript(() => {
		let n = 0;
		window.__langappFakeAi = {
			async complete() {
				throw new Error('unused');
			},
			async *stream({ signal }: { signal?: AbortSignal }) {
				yield n++ === 0 ? 'Hola.' : 'Muy';
				if (n > 1) await new Promise<void>((r) => signal?.addEventListener('abort', () => r()));
			}
		} as never;
	});
	await page.goto('/talk');
	await page.getByLabel('What do you want to talk about?').fill('food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.getByTestId('finish')).toBeEnabled();
	await page.getByLabel('Your message').fill('Hola');
	await page.getByTestId('send').click();
	await expect(page.getByTestId('streaming')).toHaveText('Muy');
	await page.getByTestId('stop').click();
	await expect(page.getByTestId('finish')).toBeEnabled();
	await expect(page.getByTestId('stop')).toHaveCount(0);
	await expect(page.locator('.bubble.assistant')).toHaveText(['Hola.', 'Muy']);
});
