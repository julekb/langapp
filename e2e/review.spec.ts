import { expect, test } from '@playwright/test';

test('review a seeded deck to the end', async ({ page }) => {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');

	await page.goto('/review');
	await expect(page.getByTestId('progress')).toHaveText('1 of 3');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	await expect(page.getByTestId('back')).toHaveCount(0);

	// Tap the card, grade with the button.
	await page.getByTestId('front').click();
	await expect(page.getByTestId('back')).toHaveText('word 1');
	await expect(page.getByText('From your class on 16 Dec')).toBeVisible();
	await expect(page.getByRole('button', { name: /Easy/ })).toContainText('day');
	await page.getByRole('button', { name: /Easy/ }).click();

	// Keyboard: Space reveals, 4 grades Easy.
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');
	await page.keyboard.press('Space');
	await page.keyboard.press('4');

	await expect(page.getByTestId('progress')).toHaveText('3 of 3');
	await page.getByRole('button', { name: 'Show answer' }).click();
	await page.keyboard.press('4');

	await expect(page.getByTestId('finished')).toBeVisible();
	await expect(page.getByTestId('reviewed-count')).toHaveText('3');
	await expect(page.getByTestId('next-due')).toContainText('Next card');

	// Stored: one review log and one rep per card.
	await page.goto('/dev/review');
	await expect(page.getByTestId('summary')).toContainText('"logs":3');
	await expect(page.getByTestId('summary')).toContainText('"reviewed":3');

	// Nothing is due any more.
	await page.goto('/review');
	await expect(page.getByTestId('empty')).toBeVisible();
	await page.getByRole('link', { name: 'Back to Today' }).click();
	await expect(page).toHaveURL(/\/$/);
});
