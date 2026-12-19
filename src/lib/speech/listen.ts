/** Listening with interim results and a silence timeout. */
import { log } from '../debug/log';

interface AlternativeLike {
	transcript: string;
}
interface ResultLike {
	0: AlternativeLike;
	length: number;
	isFinal: boolean;
}
interface EventLike {
	results: ArrayLike<ResultLike>;
}
interface RecLike {
	lang: string;
	continuous: boolean;
	interimResults: boolean;
	maxAlternatives: number;
	onresult: ((e: EventLike) => void) | null;
	onerror: ((e: { error: string }) => void) | null;
	onend: (() => void) | null;
	start(): void;
	stop(): void;
	abort(): void;
}
type Ctor = new () => RecLike;

function ctor(): Ctor | null {
	if (typeof window === 'undefined') return null;
	const w = window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor };
	return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type ListenOutcome = { ok: true; text: string } | { ok: false; error: string };

export interface ListenOpts {
	lang: string;
	/** Stop after this many ms without new speech (default 2000). */
	silenceMs?: number;
	/** Partial text while the user speaks. */
	onInterim?: (text: string) => void;
}

export interface ListenHandle {
	/** Finish: the browser delivers what it heard so far. */
	stop(): void;
	/** Throw away the result: resolves `{ ok: false, error: 'aborted' }`. */
	abort(): void;
	done: Promise<ListenOutcome>;
}

/** A function that starts listening; returns null when unsupported. Injected into the loop. */
export type ListenFn = (onInterim?: (text: string) => void) => ListenHandle | null;

/**
 * Listen for one utterance. Never throws: errors come back as `{ ok: false, error }` with the
 * browser's code ("not-allowed", "no-speech", "network"...), or "unsupported" / "aborted".
 */
export function listen(opts: ListenOpts): ListenHandle {
	const Ctor = ctor();
	if (!Ctor) {
		return { stop() {}, abort() {}, done: Promise.resolve({ ok: false, error: 'unsupported' }) };
	}
	const rec = new Ctor();
	rec.lang = opts.lang;
	rec.continuous = false;
	rec.interimResults = true;
	rec.maxAlternatives = 1;

	let resolve!: (o: ListenOutcome) => void;
	const done = new Promise<ListenOutcome>((r) => (resolve = r));
	let settled = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let text = '';
	let error: string | null = null;
	const silenceMs = opts.silenceMs ?? 2000;

	const settle = (o: ListenOutcome) => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		resolve(o);
	};
	const arm = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			try {
				rec.stop();
			} catch {
				/* already stopped */
			}
		}, silenceMs);
	};

	rec.onresult = (e) => {
		let t = '';
		for (let i = 0; i < e.results.length; i++) t += e.results[i][0]?.transcript ?? '';
		t = t.trim();
		if (!t) return;
		text = t;
		opts.onInterim?.(t);
		arm();
	};
	rec.onerror = (e) => {
		error = e.error;
		log(
			e.error === 'no-speech' || e.error === 'aborted' ? 'info' : 'warn',
			'speech',
			`Recognition error: ${e.error}`
		);
	};
	rec.onend = () => {
		if (error && !text) settle({ ok: false, error });
		else if (text) settle({ ok: true, text });
		else settle({ ok: false, error: 'no-speech' });
	};
	try {
		rec.start();
		arm();
	} catch {
		settle({ ok: false, error: 'failed' });
	}
	return {
		stop: () => {
			clearTimeout(timer);
			try {
				rec.stop();
			} catch {
				/* ignore */
			}
		},
		abort: () => {
			settle({ ok: false, error: 'aborted' });
			try {
				rec.abort();
			} catch {
				/* ignore */
			}
		},
		done
	};
}

/** `listen` bound to options, as the hands-free loop wants it. */
export function makeListen(base: Omit<ListenOpts, 'onInterim'>): ListenFn {
	return (onInterim) => (ctor() ? listen({ ...base, onInterim }) : null);
}
