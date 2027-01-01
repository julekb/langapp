import { expect, test } from '@playwright/test';

// Review shuffles the cards. This value leaves them in their original order.
test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		Math.random = () => 0.999;
	});
});

test('review a seeded deck to the end', async ({ page }) => {
	await seedReview(page);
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

async function seedReview(page: import('@playwright/test').Page) {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');
	// One direction, so each card comes once.
	await page.goto('/review');
	const toEnglish = page.getByRole('button', { name: 'Spanish to English' });
	await toEnglish.click();
	await expect(toEnglish).toHaveAttribute('aria-pressed', 'true');
}

/** The stored counts, read on the test data page. */
async function expectStored(page: import('@playwright/test').Page, logs: number, reps: number) {
	await page.goto('/dev/review');
	await expect(page.getByTestId('summary')).toContainText(`"logs":${logs},"reviewed":${reps}`);
}

test('Review has no tab bar, and Undo takes grades back one by one', async ({ page }) => {
	await seedReview(page);
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
	const undo = page.getByRole('button', { name: 'Undo' });
	const bar = page.getByRole('progressbar', { name: 'Review progress' });
	await expect(undo).toBeDisabled();

	await page.keyboard.press('Space');
	await page.keyboard.press('4');
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');
	// Again: the card stays in the session, at the end.
	await page.keyboard.press('Space');
	await page.keyboard.press('1');
	await expect(page.getByTestId('front')).toHaveText('palabra 3');
	await expect(bar).toHaveAttribute('aria-valuenow', '1');

	// The card comes back with its answer shown.
	await undo.click();
	await expect(page.getByTestId('front')).toHaveText('palabra 2');
	await expect(page.getByTestId('back')).toHaveText('word 2');
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');
	await page.keyboard.press('u');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	await expect(page.getByTestId('back')).toHaveText('word 1');
	await expect(page.getByTestId('progress')).toHaveText('1 of 3');
	await expect(bar).toHaveAttribute('aria-valuenow', '0');
	await expect(bar).toHaveAttribute('aria-valuemax', '3');
	await expect(undo).toBeDisabled();

	// The queue is as it was: each card once, in order.
	for (const n of [1, 2, 3]) {
		await expect(page.getByTestId('front')).toHaveText(`palabra ${n}`);
		if (n > 1) await page.keyboard.press('Space');
		await page.keyboard.press('4');
	}
	await expect(page.getByTestId('reviewed-count')).toHaveText('3');
	await expectStored(page, 3, 3);
});

test('Undo from the end screen brings the last card back', async ({ page }) => {
	await seedReview(page);
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	for (let i = 1; i <= 3; i++) {
		await expect(page.getByTestId('progress')).toHaveText(`${i} of 3`);
		await page.keyboard.press('Space');
		await page.keyboard.press('4');
	}
	await expect(page.getByTestId('finished')).toBeVisible();

	await page.getByRole('button', { name: 'Undo' }).click();
	await expect(page.getByTestId('finished')).toHaveCount(0);
	await expect(page.getByTestId('front')).toHaveText('palabra 3');
	await expect(page.getByTestId('back')).toHaveText('word 3');
	await expect(page.getByTestId('progress')).toHaveText('3 of 3');
	await expectStored(page, 2, 2);
});

test('Edit card changes the card on screen and keeps the place', async ({ page }) => {
	await seedReview(page);
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	await page.keyboard.press('Space');
	await page.keyboard.press('4');
	await expect(page.getByTestId('front')).toHaveText('palabra 2');
	await expect(page.getByRole('button', { name: 'Edit card' })).toHaveCount(0);
	await page.keyboard.press('Space');

	await page.getByRole('button', { name: 'Edit card' }).click();
	const sheet = page.getByRole('dialog', { name: 'Edit card' });
	await expect(sheet.getByLabel('Front')).toHaveValue('palabra 2');
	// Keys type into the fields; they neither grade nor undo.
	await sheet.getByLabel('Back').press('4');
	await sheet.getByRole('button', { name: 'Close' }).focus();
	await page.keyboard.press('u');
	await page.keyboard.press('3');
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');

	await sheet.getByLabel('Front').fill('');
	await sheet.getByRole('button', { name: 'Save and go on' }).click();
	await expect(sheet.getByRole('alert')).toHaveText('Front and back are required.');

	await sheet.getByLabel('Front').fill('la cuenta');
	await sheet.getByLabel('Back').fill('the bill');
	await sheet.getByLabel('Example').fill('¿Nos trae la cuenta, por favor?');
	await sheet.getByRole('button', { name: 'Save and go on' }).click();
	await expect(sheet).toBeHidden();
	await expect(page.getByTestId('front')).toHaveText('la cuenta');
	await expect(page.getByTestId('back')).toHaveText('the bill');
	await expect(page.getByTestId('example')).toHaveText('¿Nos trae la cuenta, por favor?');
	await expect(page.getByTestId('example').locator('strong')).toHaveText('cuenta');
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');
	await expectStored(page, 1, 1);

	// Saved, not only shown.
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('la cuenta');
});

test('each direction has its own schedule, and the choice is remembered', async ({ page }) => {
	await seedReview(page);
	await page.goto('/review');
	const front = page.getByTestId('front');
	const back = page.getByTestId('back');
	const toEnglish = page.getByRole('button', { name: 'Spanish to English' });
	const toSpanish = page.getByRole('button', { name: 'English to Spanish' });
	const mixed = page.getByRole('button', { name: 'Mixed' });
	await expect(front).toHaveText('palabra 1');
	await expect(toEnglish).toHaveAttribute('aria-pressed', 'true');
	await expect(front).toHaveText('palabra 1');

	// A grade here does not touch the other direction.
	await page.keyboard.press('Space');
	await expect(back).toHaveText('word 1');
	await page.getByRole('button', { name: /Easy/ }).click();
	await expect(front).toHaveText('palabra 2');

	await toSpanish.click();
	await expect(front).toHaveText('word 1');
	await expect(back).toHaveCount(0);
	await page.getByRole('button', { name: 'Show answer' }).click();
	await expect(back).toHaveText('palabra 1');
	await page.getByRole('button', { name: /Easy/ }).click();
	await expect(front).toHaveText('word 2');

	// Undo reaches the grade given in the other direction.
	const undo = page.getByRole('button', { name: 'Undo' });
	await undo.click();
	await expect(front).toHaveText('word 1');
	await undo.click();
	await expect(front).toHaveText('palabra 1');
	await expect(back).toHaveText('word 1');
	await page.keyboard.press('4');
	await expect(front).toHaveText('word 1');

	await page.reload();
	await expect(toSpanish).toHaveAttribute('aria-pressed', 'true');
	await expect(front).toHaveText('word 1');

	// Mixed: both directions of what is left.
	await mixed.click();
	for (const word of ['palabra 2', 'palabra 3', 'word 1', 'word 2', 'word 3']) {
		await expect(front).toHaveText(word);
		await page.keyboard.press('Space');
		await page.keyboard.press('4');
	}
	await expect(page.getByTestId('finished')).toBeVisible();
	await toSpanish.click();
	await expect(front).toHaveCount(0);
});

test('Mixed is the default and asks each new card in both directions', async ({ page }) => {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');
	await page.goto('/review');
	await expect(page.getByRole('button', { name: 'Mixed' })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByTestId('progress')).toHaveText('1 of 6');
});

test('Good finishes a new card, Hard shows it once more, Again until it is known', async ({
	page
}) => {
	await seedReview(page);
	await page.goto('/review');
	const steps = [
		['palabra 1', '3'],
		['palabra 2', '2'],
		['palabra 3', '1'],
		['palabra 2', '2'],
		['palabra 3', '1'],
		['palabra 3', '3']
	];
	for (const [i, [word, key]] of steps.entries()) {
		await expect(page.getByTestId('front')).toHaveText(word);
		await expect(page.getByTestId('back')).toHaveCount(0);
		await page.keyboard.press('Space');
		if (i === 3) await expect(page.getByRole('button', { name: /Hard/ })).toContainText('1 day');
		await expect(page.getByRole('button', { name: /Good/ })).toBeEnabled();
		await page.keyboard.press(key);
	}
	await expect(page.getByTestId('finished')).toBeVisible();
	await expect(page.getByTestId('reviewed-count')).toHaveText('3');
	await page.goto('/review');
	await expect(page.getByTestId('empty')).toBeVisible();
});

test('the order is shuffled each time a review starts', async ({ page }) => {
	await seedReview(page);
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	// With 0 the first card goes to the end: 2, 3, 1.
	await page.addInitScript(() => {
		Math.random = () => 0;
	});
	await page.goto('/review');
	for (const n of [2, 3, 1]) {
		await expect(page.getByTestId('front')).toHaveText(`palabra ${n}`);
		await page.keyboard.press('Space');
		await page.keyboard.press('4');
	}
	await expect(page.getByTestId('finished')).toBeVisible();
});
