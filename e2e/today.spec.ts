import { expect, test } from '@playwright/test';

test('Today shows the queue count, links to settings, and Done after review', async ({ page }) => {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');

	await page.goto('/');
	await expect(page.getByTestId('flashcards-sub')).toContainText('3 cards');
	await expect(page.getByTestId('writing-row')).toContainText('Coming soon');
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
