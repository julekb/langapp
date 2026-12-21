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

test('Listen and Say it appear only with browser support and mark differing words', async ({
	page
}) => {
	await page.addInitScript(() => {
		class FakeRecognition {
			lang = '';
			onresult: ((e: unknown) => void) | null = null;
			onerror: ((e: unknown) => void) | null = null;
			onend: (() => void) | null = null;
			start() {
				setTimeout(() => {
					this.onresult?.({ results: [[{ transcript: 'Palabra uno' }]] });
					this.onend?.();
				}, 10);
			}
			stop() {}
		}
		(window as unknown as Record<string, unknown>).SpeechRecognition = FakeRecognition;
		(window as unknown as Record<string, unknown>).webkitSpeechRecognition = FakeRecognition;
	});
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');

	await page.getByRole('button', { name: 'Say it' }).click();
	await expect(page.getByTestId('heard')).toContainText('palabra');
	// "1" was not heard, so it is marked; "uno" is extra.
	await expect(page.getByTestId('heard').locator('[data-ok="false"]')).toHaveText('1');
	// Tapping the speech buttons does not reveal the answer.
	await expect(page.getByTestId('back')).toHaveCount(0);
});

test('Say it is hidden when recognition is missing', async ({ page }) => {
	await page.addInitScript(() => {
		delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
		delete (window as unknown as Record<string, unknown>).SpeechRecognition;
	});
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');
	await page.goto('/review');
	await expect(page.getByTestId('front')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Say it' })).toHaveCount(0);
});

async function seedReview(page: import('@playwright/test').Page) {
	await page.goto('/dev/review');
	await page.getByRole('button', { name: 'Seed 3 cards' }).click();
	await expect(page.getByTestId('summary')).toContainText('"cards":3');
}

test('the first card does not wait for voices, Listen is added when one arrives', async ({
	page
}) => {
	await page.addInitScript(() => {
		const times: { asked?: number; shown?: number } = {};
		let voices: unknown[] = [];
		let changed = () => {};
		Object.assign(window, {
			__times: times,
			__loadVoice: () => {
				voices = [{ lang: 'es-ES', name: 'Fake', localService: true }];
				changed();
			}
		});
		Object.defineProperty(window, 'speechSynthesis', {
			configurable: true,
			value: {
				// First asked for right after the queue is loaded.
				getVoices() {
					times.asked ??= performance.now();
					return voices;
				},
				addEventListener(_: string, fn: () => void) {
					changed = fn;
				},
				removeEventListener() {},
				cancel() {}
			}
		});
		new MutationObserver(() => {
			if (document.querySelector('[data-testid="front"]')) times.shown ??= performance.now();
		}).observe(document, { childList: true, subtree: true });
	});
	await seedReview(page);
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	await expect(page.getByRole('button', { name: 'Listen' })).toHaveCount(0);
	const wait = await page.evaluate(() => {
		const t = (window as never as { __times: { asked: number; shown: number } }).__times;
		return t.shown - t.asked;
	});
	expect(wait).toBeLessThan(500);

	await page.evaluate(() => (window as never as { __loadVoice(): void }).__loadVoice());
	await expect(page.getByRole('button', { name: 'Listen' })).toBeVisible();
});

test('a voice error does not break the review', async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(window, 'speechSynthesis', {
			configurable: true,
			value: {
				getVoices() {
					throw new Error('no voices');
				},
				cancel() {}
			}
		});
	});
	await seedReview(page);
	await page.goto('/review');
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
	await page.getByRole('button', { name: 'Show answer' }).click();
	await page.getByRole('button', { name: /Easy/ }).click();
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');
	await expect(page.getByRole('button', { name: 'Listen' })).toHaveCount(0);
});
