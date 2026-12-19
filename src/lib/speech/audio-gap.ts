/**
 * On iOS, starting speech recognition right after speech output leaves the microphone muted
 * ("Source is muted"). Speech output records when it last stopped, and listening waits for a
 * short gap after that.
 */
let lastOutputEnd = 0;

export function markOutputEnded(): void {
	lastOutputEnd = Date.now();
}

export const OUTPUT_GAP_MS = 600;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves once speech output has been silent for `gapMs`. Gives up after `maxMs`. */
export async function waitForQuietOutput(gapMs = OUTPUT_GAP_MS, maxMs = 15_000): Promise<void> {
	const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
	const start = Date.now();
	while (Date.now() - start < maxMs) {
		if (synth && (synth.speaking || synth.pending)) {
			markOutputEnded();
			await sleep(100);
			continue;
		}
		const wait = lastOutputEnd + gapMs - Date.now();
		if (wait <= 0) return;
		await sleep(wait);
	}
}

/** Resolves when the page is visible (recognition fails with not-allowed while hidden). */
export function waitForVisible(): Promise<void> {
	if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const on = () => {
			if (document.visibilityState === 'hidden') return;
			document.removeEventListener('visibilitychange', on);
			resolve();
		};
		document.addEventListener('visibilitychange', on);
	});
}
