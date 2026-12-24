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

/**
 * Only the prefixed constructor, as on iPhone. `mode` says what a session does; `__mic` records
 * the calls, and whether start() ran while the tap was still being handled.
 */
async function fakeWebkitMic(page: import('@playwright/test').Page) {
	await page.addInitScript(() => {
		const mic = { mode: 'silent', starts: 0, aborts: 0, inTap: false };
		class FakeRecognition {
			onresult: ((e: unknown) => void) | null = null;
			onerror: ((e: unknown) => void) | null = null;
			onend: (() => void) | null = null;
			start() {
				mic.starts++;
				mic.inTap = window.event?.type === 'click';
				const mode = mic.mode;
				if (mode === 'silent') return;
				setTimeout(() => {
					if (mode === 'heard') {
						this.onresult?.({ results: [{ 0: { transcript: 'palabra 1' }, isFinal: true }] });
					} else this.onerror?.({ error: mode });
					this.onend?.();
				}, 10);
			}
			stop() {}
			abort() {
				mic.aborts++;
			}
		}
		Object.assign(window, {
			__mic: mic,
			SpeechRecognition: undefined,
			webkitSpeechRecognition: FakeRecognition
		});
	});
	await seedReview(page);
	await page.goto('/');
	await page.locator('a[href$="/review"]').first().click();
	await expect(page.getByTestId('front')).toHaveText('palabra 1');
}

type Mic = { mode: string; starts: number; aborts: number; inTap: boolean };
const mic = (page: import('@playwright/test').Page) =>
	page.evaluate(() => (window as never as { __mic: Mic }).__mic);
const setMic = (page: import('@playwright/test').Page, mode: string) =>
	page.evaluate((m) => ((window as never as { __mic: Mic }).__mic.mode = m), mode);

test('Say it starts inside the tap and shows one note, only for real errors', async ({ page }) => {
	await fakeWebkitMic(page);
	const say = page.getByRole('button', { name: 'Say it' });
	const note = page.locator('.speech [role="status"]');

	for (const quiet of ['no-speech', 'aborted']) {
		await setMic(page, quiet);
		await say.click();
		await expect(say).toBeEnabled();
		await expect(note).toHaveCount(0);
	}
	expect((await mic(page)).inTap).toBe(true);

	await setMic(page, 'not-allowed');
	await say.click();
	await expect(note).toHaveText('Say it needs microphone and speech recognition access.');
	await setMic(page, 'network');
	await say.click();
	await expect(say).toBeEnabled();
	await expect(note).toHaveCount(1);

	await setMic(page, 'heard');
	await say.click();
	await expect(page.getByText('Matches.')).toBeVisible();
});

test('leaving the card or the page stops Say it listening', async ({ page }) => {
	await fakeWebkitMic(page);
	await page.getByRole('button', { name: 'Say it' }).click();
	await expect(page.getByRole('button', { name: 'Listening…' })).toBeVisible();

	await page.getByRole('button', { name: 'Show answer' }).click();
	await page.getByRole('button', { name: /Easy/ }).click();
	await expect(page.getByTestId('progress')).toHaveText('2 of 3');
	await expect(page.getByRole('button', { name: 'Say it' })).toBeEnabled();
	await expect.poll(async () => (await mic(page)).aborts).toBe(1);

	await page.getByRole('button', { name: 'Say it' }).click();
	// No tab bar on Review: Close goes back.
	await page.getByRole('button', { name: 'Close review' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect.poll(async () => (await mic(page)).aborts).toBe(2);
});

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
	await expect(toSpanish).toContainText('3');

	// A grade here does not touch the other direction.
	await page.keyboard.press('Space');
	await expect(back).toHaveText('word 1');
	await page.getByRole('button', { name: /Easy/ }).click();
	await expect(front).toHaveText('palabra 2');
	await expect(toEnglish).toContainText('2');
	await expect(toSpanish).toContainText('3');

	await toSpanish.click();
	await expect(front).toHaveText('word 1');
	await expect(back).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Say it' })).toHaveCount(0);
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

	// Mixed: word 1 was seen today, and the other two start with Spanish.
	await mixed.click();
	await expect(mixed).toContainText('2');
	for (const n of [2, 3]) {
		await expect(front).toHaveText(`palabra ${n}`);
		await page.keyboard.press('Space');
		await page.keyboard.press('4');
	}
	// Done here, but the switch still leads to the other direction.
	await expect(page.getByTestId('finished')).toBeVisible();
	await toSpanish.click();
	await expect(front).toHaveText('word 1');
});
