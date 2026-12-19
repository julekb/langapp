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
