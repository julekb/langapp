/** Speak long text sentence by sentence (Chrome cuts long utterances). */
import { log } from '../debug/log';
import { markOutputEnded } from './audio-gap';
import { audioForSpeaking, audioSpeakingDone } from './audio-session';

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

/** Utterances being spoken. Safari can drop events of utterances that get garbage collected. */
const live = new Set<SpeechSynthesisUtterance>();

const synthState = (s: SpeechSynthesis) =>
	`speaking=${s.speaking} pending=${s.pending} paused=${s.paused}`;

/** Speak `text` in order. Resolves when finished, cancelled, or if TTS is unavailable. */
export function speakText(text: string, opts: SpeakTextOptions): Promise<void> {
	const s = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
	const chunks = splitSentences(text);
	const { voice, rate, signal } = opts;
	if (!s) {
		log('warn', 'tts', 'speechSynthesis is not available');
		return Promise.resolve();
	}
	if (!chunks.length || signal?.aborted) return Promise.resolve();
	const t0 = Date.now();
	const say = (level: 'info' | 'warn', msg: string) =>
		log(level, 'tts', `+${Date.now() - t0}ms ${msg}`);
	say(
		'info',
		`start: ${chunks.length} part(s), ${text.length} chars, voice="${voice.name}" (${voice.lang}${voice.localService ? ', local' : ''}), rate=${rate ?? 1}, before: ${synthState(s)}`
	);
	return new Promise((resolve) => {
		let i = 0;
		let finished = false;
		let stall: ReturnType<typeof setTimeout> | undefined;
		let current: SpeechSynthesisUtterance | null = null;
		const finish = (why: string) => {
			if (finished) return;
			finished = true;
			clearTimeout(stall);
			if (current) live.delete(current);
			markOutputEnded();
			audioSpeakingDone();
			signal?.removeEventListener('abort', onAbort);
			say('info', `done (${why})`);
			resolve();
		};
		const onAbort = () => {
			s.cancel();
			finish('cancelled');
		};
		signal?.addEventListener('abort', onAbort);
		const next = () => {
			if (finished) return;
			clearTimeout(stall);
			if (current) live.delete(current);
			if (i >= chunks.length) return finish('finished');
			const chunk = chunks[i++];
			const n = i;
			const u = new SpeechSynthesisUtterance(chunk);
			current = u;
			live.add(u);
			u.voice = voice;
			u.lang = voice.lang;
			if (rate) u.rate = rate;
			u.onstart = () => n === 1 && say('info', 'speaking');
			u.onend = next;
			u.onerror = (e) => {
				say('warn', `part ${n} error: ${(e as SpeechSynthesisErrorEvent).error ?? 'unknown'}`);
				next();
			};
			// iOS sometimes never finishes an utterance: move on after a generous time.
			const limit = 5000 + chunk.length * 150;
			stall = setTimeout(() => {
				say('warn', `part ${n} stalled after ${limit}ms (${synthState(s)}), skipping`);
				u.onend = u.onerror = null;
				s.cancel();
				next();
			}, limit);
			if (s.paused) {
				say('warn', 'speechSynthesis was paused, resuming');
				s.resume();
			}
			s.speak(u);
		};
		audioForSpeaking();
		s.cancel();
		next();
	});
}
