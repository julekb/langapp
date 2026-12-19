/** Speech recognition through SpeechRecognition / webkitSpeechRecognition. */
import { logWarn } from '../debug/log';
import { audioForListening } from './audio-session';

interface RecognitionResultLike {
	0: { transcript: string };
	length: number;
}
interface RecognitionEventLike {
	results: ArrayLike<RecognitionResultLike>;
}
interface RecognitionLike {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	maxAlternatives: number;
	onresult: ((e: RecognitionEventLike) => void) | null;
	onerror: ((e: { error: string }) => void) | null;
	onend: (() => void) | null;
	start(): void;
	stop(): void;
	abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function ctor(): RecognitionCtor | null {
	if (typeof window === 'undefined') return null;
	const w = window as unknown as {
		SpeechRecognition?: RecognitionCtor;
		webkitSpeechRecognition?: RecognitionCtor;
	};
	return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** False in Firefox and other browsers without recognition: hide Say it. */
export function recognitionSupported(): boolean {
	return ctor() !== null;
}

export interface Listener {
	stop(): void;
}

export interface ListenOptions {
	lang: string;
	onResult(transcript: string): void;
	/** `error` is the browser's code, e.g. "not-allowed", "network", "no-speech". */
	onError(error: string): void;
	onEnd(): void;
}

/** Listen for one phrase. Returns null when recognition is not supported. */
export function listenOnce(options: ListenOptions): Listener | null {
	const Ctor = ctor();
	if (!Ctor) return null;
	const rec = new Ctor();
	rec.lang = options.lang;
	rec.continuous = false;
	rec.interimResults = false;
	rec.maxAlternatives = 1;
	let got = false;
	rec.onresult = (e) => {
		const last = e.results[e.results.length - 1];
		const text = last?.[0]?.transcript ?? '';
		if (text) {
			got = true;
			options.onResult(text);
		}
	};
	rec.onerror = (e) => {
		logWarn('speech', `Recognition error: ${e.error}`);
		options.onError(e.error);
	};
	rec.onend = () => {
		if (!got) options.onError('no-speech');
		options.onEnd();
	};
	try {
		audioForListening();
		rec.start();
	} catch {
		options.onError('failed');
		options.onEnd();
		return null;
	}
	return { stop: () => rec.stop() };
}
