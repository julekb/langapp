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
	onerror: ((e: { error: string; message?: string }) => void) | null;
	onend: (() => void) | null;
	onstart?: (() => void) | null;
	onaudiostart?: (() => void) | null;
	onspeechstart?: (() => void) | null;
	onspeechend?: (() => void) | null;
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

/** iPhone and iPad (iPadOS reports itself as a Mac with touch). */
export function isIOS(): boolean {
	if (typeof navigator === 'undefined') return false;
	const ua = navigator.userAgent ?? '';
	return (
		/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)
	);
}

export type ListenOutcome = { ok: true; text: string } | { ok: false; error: string };

export interface ListenOpts {
	lang: string;
	/** Finish after this many ms without new speech, once something was heard (default 2000). */
	silenceMs?: number;
	/** Partial text while the user speaks. */
	onInterim?: (text: string) => void;
	/**
	 * Never cut a session with stop() or abort(); let the browser end it. On iOS, one cut
	 * session leaves every later session deaf (WebKit bug 321436). Defaults to true on iOS.
	 */
	gentle?: boolean;
	/** Without gentle: give up after this many ms when nothing is heard (default 10000). */
	noSpeechMs?: number;
}

export interface ListenHandle {
	/** Finish: deliver what was heard so far. */
	stop(): void;
	/** Throw away the result: resolves `{ ok: false, error: 'aborted' }`. */
	abort(): void;
	done: Promise<ListenOutcome>;
}

/** A function that starts listening; returns null when unsupported. Injected into the loop. */
export type ListenFn = (onInterim?: (text: string) => void) => ListenHandle | null;

/** Resolves when the last session the browser is still running has ended. */
let running: Promise<void> | null = null;
/** How long to wait for a previous gentle session to end before starting anyway. */
export const PREVIOUS_SESSION_WAIT_MS = 6000;
let sessionCount = 0;

/**
 * Listen for one utterance. Never throws: errors come back as `{ ok: false, error }` with the
 * browser's code ("not-allowed", "no-speech", "network"...), or "unsupported" / "aborted".
 */
export function listen(opts: ListenOpts): ListenHandle {
	const Ctor = ctor();
	if (!Ctor) {
		log('warn', 'speech', 'Speech recognition is not supported in this browser');
		return { stop() {}, abort() {}, done: Promise.resolve({ ok: false, error: 'unsupported' }) };
	}
	const id = ++sessionCount;
	const gentle = opts.gentle ?? isIOS();
	const silenceMs = opts.silenceMs ?? 2000;
	const noSpeechMs = opts.noSpeechMs ?? 10_000;
	const t0 = Date.now();
	const say = (level: 'info' | 'warn', msg: string) =>
		log(level, 'speech', `#${id} +${Date.now() - t0}ms ${msg}`);

	let resolve!: (o: ListenOutcome) => void;
	const done = new Promise<ListenOutcome>((r) => (resolve = r));
	let settled = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let text = '';
	let error: string | null = null;
	let rec: RecLike | null = null;
	let ended!: () => void;
	const endedPromise = new Promise<void>((r) => (ended = r));

	const settle = (o: ListenOutcome, why: string) => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		say('info', `Done (${why}): ${o.ok ? `heard ${o.text.length} chars` : o.error}`);
		resolve(o);
	};
	const cut = (how: 'stop' | 'abort', why: string) => {
		if (!rec) return;
		say('info', `${how}() (${why})`);
		try {
			rec[how]();
		} catch {
			/* already stopped */
		}
	};
	const arm = (ms: number, why: string) => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			if (gentle) {
				// Hand over what we have and let the browser end the session by itself.
				if (text) settle({ ok: true, text }, why);
			} else cut('stop', why);
		}, ms);
	};

	function begin() {
		if (settled) {
			ended();
			return;
		}
		const r = new Ctor!();
		rec = r;
		r.lang = opts.lang;
		r.continuous = false;
		r.interimResults = true;
		r.maxAlternatives = 1;
		r.onstart = () => say('info', 'started');
		r.onaudiostart = () => say('info', 'audio started');
		r.onspeechstart = () => say('info', 'speech started');
		r.onspeechend = () => say('info', 'speech ended');
		r.onresult = (e) => {
			let t = '';
			let final = false;
			for (let i = 0; i < e.results.length; i++) {
				t += e.results[i][0]?.transcript ?? '';
				final ||= !!e.results[i].isFinal;
			}
			t = t.trim();
			if (!t) return;
			if (!text) say('info', 'first words heard');
			text = t;
			opts.onInterim?.(t);
			if (final && gentle) settle({ ok: true, text }, 'final result');
			else arm(silenceMs, `silence ${silenceMs}ms`);
		};
		r.onerror = (e) => {
			error = e.error;
			say(
				e.error === 'no-speech' || e.error === 'aborted' ? 'info' : 'warn',
				`error: ${e.error}${e.message ? ` (${e.message})` : ''}`
			);
		};
		r.onend = () => {
			say('info', 'ended');
			ended();
			if (error && !text) settle({ ok: false, error }, 'browser error');
			else if (text) settle({ ok: true, text }, 'session ended');
			else settle({ ok: false, error: 'no-speech' }, 'nothing heard');
		};
		say('info', `start lang=${opts.lang} gentle=${gentle} silenceMs=${silenceMs}`);
		try {
			r.start();
			if (!gentle) arm(noSpeechMs, `nothing heard in ${noSpeechMs}ms`);
		} catch (e) {
			say('warn', `start() threw: ${e instanceof Error ? e.message : String(e)}`);
			ended();
			settle({ ok: false, error: 'failed' }, 'start failed');
		}
	}

	// Only gentle sessions can outlive their handle, so only they need to be waited for.
	const previous = running;
	if (gentle) running = endedPromise;
	if (gentle && previous) {
		say('info', 'waiting for the previous session to end');
		const wait = new Promise<void>((r) => setTimeout(r, PREVIOUS_SESSION_WAIT_MS));
		void Promise.race([previous, wait]).then(begin);
	} else {
		begin();
	}

	return {
		stop: () => {
			clearTimeout(timer);
			if (gentle) {
				if (text) settle({ ok: true, text }, 'stopped by user');
				else settle({ ok: false, error: 'no-speech' }, 'stopped by user');
			} else cut('stop', 'stopped by user');
		},
		abort: () => {
			settle({ ok: false, error: 'aborted' }, 'aborted by app');
			if (!gentle) cut('abort', 'aborted by app');
		},
		done
	};
}

/** `listen` bound to options, as the hands-free loop wants it. */
export function makeListen(base: Omit<ListenOpts, 'onInterim'>): ListenFn {
	return (onInterim) => (ctor() ? listen({ ...base, onInterim }) : null);
}
