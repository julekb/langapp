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
				const text =
					n === 1 ? 'Hola, ¿qué tal?' : `[[yo quiere => yo quiero]]\nRespuesta ${n - 1}.`;
				for (const word of text.split(' ')) yield `${word} `;
			}
		} as never;

		// Fake recognition: each start() "hears" the next phrase, then ends.
		// After the phrases run out, the fake mic stays silent (like a quiet room).
		const phrases = ['Quiero una pizza', 'Me llamo Ana'];
		let heard = 0;
		// Whether each start() ran inside a tap, as iPhone needs.
		const startedInTap: boolean[] = [];
		let inTap = false;
		window.addEventListener('click', () => (inTap = true), true);
		window.addEventListener('click', () => (inTap = false));
		(window as unknown as { __startedInTap: boolean[] }).__startedInTap = startedInTap;
		class FakeRecognition {
			lang = '';
			continuous = false;
			interimResults = true;
			maxAlternatives = 1;
			onresult: ((e: unknown) => void) | null = null;
			onerror: ((e: unknown) => void) | null = null;
			onend: (() => void) | null = null;
			start() {
				startedInTap.push(inTap);
				if (heard >= phrases.length) return;
				const text = phrases[heard++];
				setTimeout(() => {
					this.onresult?.({ results: [{ 0: { transcript: text }, length: 1, isFinal: true }] });
					setTimeout(() => this.onend?.(), 50);
				}, 100);
			}
			stop() {
				this.onend?.();
			}
			abort() {}
		}
		Object.assign(window, { SpeechRecognition: FakeRecognition });

		const spoken: string[] = [];
		(window as unknown as { __spoken: string[] }).__spoken = spoken;
		const voice = { lang: 'es-ES', name: 'Fake', default: true, localService: true, voiceURI: 'f' };
		class FakeUtterance {
			text: string;
			voice: unknown;
			lang = '';
			rate = 1;
			onend: (() => void) | null = null;
			onerror: (() => void) | null = null;
			constructor(text: string) {
				this.text = text;
			}
		}
		Object.assign(window, { SpeechSynthesisUtterance: FakeUtterance });
		Object.defineProperty(window, 'speechSynthesis', {
			configurable: true,
			value: {
				getVoices: () => [voice],
				addEventListener() {},
				removeEventListener() {},
				cancel() {},
				speak(u: FakeUtterance) {
					spoken.push(u.text);
					setTimeout(() => u.onend?.(), 30);
				}
			}
		});
	});
});

async function startChat(page: import('@playwright/test').Page) {
	await page.goto('/talk');
	await page.getByLabel('What do you want to talk about?').fill('food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.bubble.assistant').first()).toContainText('Hola, ¿qué tal?');
	await expect(page.getByTestId('finish')).toBeEnabled();
}

const spoken = (page: import('@playwright/test').Page) =>
	page.evaluate(() => (window as never as { __spoken: string[] }).__spoken);
const startedInTap = (page: import('@playwright/test').Page) =>
	page.evaluate(() => (window as never as { __startedInTap: boolean[] }).__startedInTap);

test('Talk voice: mic fills the input, user sends, reply is spoken', async ({ page }) => {
	await startChat(page);
	await expect(page.getByTestId('speaker')).toBeVisible();
	await page.getByTestId('mic').click();
	await expect(page.getByRole('button', { name: 'Stop listening' })).toBeVisible();
	await expect(page.getByLabel('Your message')).toHaveValue('Quiero una pizza');
	expect(await startedInTap(page)).toEqual([true]);
	// The heard text waits for the learner: it is not sent by itself.
	await expect(page.locator('.bubble.user')).toHaveCount(0);
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.user')).toHaveText('Quiero una pizza');
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Respuesta 1.');
	await expect.poll(() => spoken(page)).toContain('Respuesta 1.');
	// Marks are shown as a correction, never read aloud.
	await expect(page.getByTestId('correction')).toHaveText('yo quiere yo quiero');
	expect((await spoken(page)).join(' ')).not.toMatch(/\[|=>|quiere/);
});

test('Talk voice: mic and Send share one button', async ({ page }) => {
	await startChat(page);
	const round = page.locator('.round');
	await expect(round).toHaveCount(1);
	await expect(round).toHaveAccessibleName('Mic');
	await page.getByLabel('Your message').fill('Hola');
	await expect(round).toHaveAccessibleName('Send');
	await page.getByLabel('Your message').fill(' ');
	await expect(round).toHaveAccessibleName('Mic');
});

test('Talk voice: stopping the mic keeps the heard text and does not send it', async ({ page }) => {
	await page.addInitScript(() => {
		class SlowRecognition {
			onresult: ((e: unknown) => void) | null = null;
			onend: (() => void) | null = null;
			start() {
				setTimeout(
					() =>
						this.onresult?.({
							results: [{ 0: { transcript: 'Me llamo Ana' }, length: 1, isFinal: false }]
						}),
					50
				);
			}
			stop() {
				this.onend?.();
			}
			abort() {}
		}
		Object.assign(window, { SpeechRecognition: SlowRecognition });
	});
	await startChat(page);
	await page.getByTestId('mic').click();
	await expect(page.getByTestId('mic-interim')).toHaveText('Me llamo Ana');
	await page.getByRole('button', { name: 'Stop listening' }).click();
	await expect(page.getByLabel('Your message')).toHaveValue('Me llamo Ana');
	await expect(page.getByTestId('send')).toBeEnabled();
	await expect(page.locator('.bubble.user')).toHaveCount(0);
});

test('Talk voice: Voice off stops reading replies aloud', async ({ page }) => {
	await startChat(page);
	await page.getByRole('button', { name: 'Voice on' }).click();
	await expect(page.getByRole('button', { name: 'Voice off' })).toBeVisible();
	const before = (await spoken(page)).length;
	await page.getByLabel('Your message').fill('Hola');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.assistant').nth(1)).toHaveText('Respuesta 1.');
	await expect(page.getByTestId('finish')).toBeEnabled();
	expect((await spoken(page)).length).toBe(before);
});

test.describe('on iPhone', () => {
	test.use({
		userAgent:
			'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
	});

	test('Talk voice: hands-free waits for Tap to talk and starts listening in the tap', async ({
		page
	}) => {
		await startChat(page);
		await page.getByTestId('hf-start').click();
		await expect(page.getByTestId('hf-sound-hint')).toBeVisible();
		// The opening may be read first; then every turn starts from a tap.
		for (const text of ['Quiero una pizza', 'Me llamo Ana']) {
			const turn = page.locator('.bubble.user', { hasText: text });
			await expect(page.getByTestId('hf-talk').or(turn).first()).toBeVisible();
			if (!(await turn.isVisible())) await page.getByTestId('hf-talk').click();
			await expect(turn).toBeVisible();
			await expect(page.getByTestId('hf-status')).toHaveText('Your turn');
		}
		const starts = await startedInTap(page);
		expect(starts).toEqual([true, true]);
		await page.getByTestId('hf-stop').click();
		await expect(page.getByTestId('mic')).toBeVisible();
	});
});

test('Talk voice: hands-free runs two turns, then Stop', async ({ page }) => {
	await startChat(page);
	await page.getByTestId('hf-start').click();
	await expect(page.getByTestId('hf-panel')).toBeVisible();
	await expect(page.locator('.bubble.user')).toHaveCount(2, { timeout: 15_000 });
	await expect(page.locator('.bubble.user').nth(0)).toHaveText('Quiero una pizza');
	await expect(page.locator('.bubble.user').nth(1)).toHaveText('Me llamo Ana');
	await expect(page.locator('.bubble.assistant')).toHaveCount(3);
	await expect(page.getByTestId('correction')).toHaveCount(2);
	expect((await spoken(page)).join(' ')).not.toMatch(/\[|=>|quiere/);
	await expect(page.getByTestId('hf-status')).toHaveText('Listening');
	await page.getByTestId('hf-stop').click();
	await expect(page.getByTestId('hf-panel')).toBeHidden();
	await expect(page.getByTestId('mic')).toBeVisible();
});

test('Talk voice: mic and hands-free hidden without recognition', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
		w.SpeechRecognition = undefined;
		w.webkitSpeechRecognition = undefined;
	});
	await startChat(page);
	await expect(page.getByTestId('mic')).toHaveCount(0);
	await expect(page.getByTestId('send')).toBeDisabled();
	await page.getByLabel('Your message').fill('Hola');
	await expect(page.getByTestId('send')).toBeEnabled();
	await expect(page.getByTestId('hf-start')).toHaveCount(0);
});
