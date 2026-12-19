import { expect, test } from '@playwright/test';

test('Write: exercise, answer, check, attempt saved in Recent', async ({ page }) => {
	await page.addInitScript(() => {
		window.__langappFakeAi = {
			async complete(opts: { task: string }) {
				if (opts.task === 'writingExercise') {
					return { prompt: 'Escribe una frase sobre tu casa.' };
				}
				return {
					corrected: 'Mi casa es grande.',
					ok: false,
					mistakes: [
						{
							wrong: 'Mi casa es grando',
							right: 'Mi casa es grande',
							explanation: 'Adjective ending'
						}
					],
					tip: 'Casa is feminine, but grande has one form.'
				};
			}
		} as never;
	});
	await page.goto('/write');
	await expect(page.getByText('No attempts yet.')).toBeVisible();

	await page.getByRole('button', { name: 'Fill the gap' }).click();
	await page.getByRole('button', { name: 'New exercise' }).click();
	await expect(page.getByTestId('prompt')).toHaveText('Escribe una frase sobre tu casa.');

	await page.getByLabel('Your answer').fill('Mi casa es grando');
	await page.getByRole('button', { name: 'Check' }).click();
	await expect(page.getByTestId('corrected')).toHaveText('Mi casa es grande.');
	await expect(page.getByText('Adjective ending')).toBeVisible();
	await expect(page.getByText('Casa is feminine')).toBeVisible();

	const recent = page.getByTestId('recent');
	await expect(recent).toContainText('Fill the gap');
	await expect(recent).toContainText('1 mistake');

	await page.getByRole('button', { name: /^Delete Fill the gap attempt/ }).click();
	await expect(page.getByText('No attempts yet.')).toBeVisible();
	await expect(recent).toHaveCount(0);
});

test('Write: AI errors show a plain message', async ({ page }) => {
	await page.goto('/write');
	await page.getByRole('button', { name: 'New exercise' }).click();
	await expect(page.getByTestId('error')).toHaveText('Add your Claude API key in Settings first');
});
