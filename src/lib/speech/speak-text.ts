/** Speak long text sentence by sentence (Chrome cuts long utterances). */
import { markOutputEnded } from './audio-gap';

/** Split into sentences, then pack/split so each chunk is at most `max` characters. */
export function splitSentences(text: string, max = 200): string[] {
	const sentences = text
		.replace(/[ \t]+/g, ' ')
		.trim()
		.split(/(?<=[.!?…]+['")»]?)\s+|\n+/);
	const out: string[] = [];
	for (const raw of sentences) {
		let s = raw.trim();
		if (!/[\p{L}\p{N}]/u.test(s)) continue;
		while (s.length > max) {
			let cut = s.lastIndexOf(' ', max);
			if (cut <= 0) cut = max;
			out.push(s.slice(0, cut).trim());
			s = s.slice(cut).trim();
		}
		if (s) out.push(s);
	}
	return out;
}

export interface SpeakTextOptions {
	voice: SpeechSynthesisVoice;
	rate?: number;
	/** Abort to cancel: speech stops and the promise resolves. */
	signal?: AbortSignal;
}

/** Speak `text` in order. Resolves when finished, cancelled, or if TTS is unavailable. */
export function speakText(text: string, opts: SpeakTextOptions): Promise<void> {
	const s = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
	const chunks = splitSentences(text);
	const { voice, rate, signal } = opts;
	if (!s || !chunks.length || signal?.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		let i = 0;
		let finished = false;
		const finish = () => {
			if (finished) return;
			finished = true;
			markOutputEnded();
			signal?.removeEventListener('abort', onAbort);
			resolve();
		};
		const onAbort = () => {
			s.cancel();
			finish();
		};
		signal?.addEventListener('abort', onAbort);
		const next = () => {
			if (finished) return;
			if (i >= chunks.length) return finish();
			const u = new SpeechSynthesisUtterance(chunks[i++]);
			u.voice = voice;
			u.lang = voice.lang;
			if (rate) u.rate = rate;
			u.onend = next;
			u.onerror = next;
			s.speak(u);
		};
		s.cancel();
		next();
	});
}
