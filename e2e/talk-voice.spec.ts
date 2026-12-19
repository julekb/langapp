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
				const text = n === 1 ? 'Hola, ¿qué tal?' : `Respuesta ${n - 1}.`;
				for (const word of text.split(' ')) yield `${word} `;
			}
		} as never;

		// Fake recognition: each start() "hears" the next phrase, then ends.
		// After the phrases run out, the fake mic stays silent (like a quiet room).
		const phrases = ['Quiero una pizza', 'Me llamo Ana'];
		let heard = 0;
		class FakeRecognition {
			lang = '';
			continuous = false;
			interimResults = true;
			maxAlternatives = 1;
			onresult: ((e: unknown) => void) | null = null;
			onerror: ((e: unknown) => void) | null = null;
			onend: (() => void) | null = null;
			start() {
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
	await page.getByLabel('What do you want to practice?').fill('food');
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('.bubble.assistant').first()).toContainText('Hola, ¿qué tal?');
	await expect(page.getByTestId('send')).toBeVisible();
}

test('Talk voice: mic fills the input, user sends, reply is spoken', async ({ page }) => {
	await startChat(page);
	await expect(page.getByTestId('speaker')).toBeVisible();
	await page.getByTestId('mic').click();
	await expect(page.getByLabel('Your message')).toHaveValue('Quiero una pizza');
	await page.getByTestId('send').click();
	await expect(page.locator('.bubble.user')).toHaveText('Quiero una pizza');
	await expect(page.locator('.bubble.assistant').nth(1)).toContainText('Respuesta 1.');
	await expect
		.poll(() => page.evaluate(() => (window as never as { __spoken: string[] }).__spoken))
		.toContain('Respuesta 1.');
});

test('Talk voice: hands-free runs two turns, then Stop', async ({ page }) => {
	await startChat(page);
	await page.getByTestId('hf-start').click();
	await expect(page.getByTestId('hf-panel')).toBeVisible();
	await expect(page.locator('.bubble.user')).toHaveCount(2, { timeout: 15_000 });
	await expect(page.locator('.bubble.user').nth(0)).toHaveText('Quiero una pizza');
	await expect(page.locator('.bubble.user').nth(1)).toHaveText('Me llamo Ana');
	await expect(page.locator('.bubble.assistant')).toHaveCount(3);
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
	await expect(page.getByTestId('hf-start')).toHaveCount(0);
});
