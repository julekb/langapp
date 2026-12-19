/**
 * On iOS, starting speech recognition right after speech output leaves the microphone muted
 * ("Source is muted"). Speech output records when it last stopped, and listening waits for a
 * short gap after that.
 */
let lastOutputEnd = 0;

export function markOutputEnded(): void {
	lastOutputEnd = Date.now();
}

/** When speech output last stopped (epoch ms, 0 if never). */
export const lastOutputEnded = () => lastOutputEnd;

export const OUTPUT_GAP_MS = 350;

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

/**
 * Say a short cue and resolve shortly after it ends. On iOS a speech recognition session that
 * starts right after speech output hears the user; one that starts in silence often stays deaf
 * (WebKit bug 321436).
 */
export function speakCue(text: string, lang: string, timeoutMs = 4000): Promise<void> {
	const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
	if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return Promise.resolve();
	return new Promise((resolve) => {
		let done = false;
		const finish = () => {
			if (done) return;
			done = true;
			markOutputEnded();
			resolve();
		};
		const u = new SpeechSynthesisUtterance(text);
		u.lang = lang;
		u.onend = finish;
		u.onerror = finish;
		setTimeout(finish, timeoutMs);
		synth.speak(u);
	});
}
