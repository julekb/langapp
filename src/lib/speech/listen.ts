/** Listening with interim results and a silence timeout. */
import { audioForListening } from './audio-session';
import { log } from '../debug/log';
import { isIOS } from '../platform/index';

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
	onsoundstart?: (() => void) | null;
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

/** False in Firefox and other browsers without recognition: hide the mic and Say it. */
export function recognitionSupported(): boolean {
	return ctor() !== null;
}

export { isIOS };

export type ListenOutcome = { ok: true; text: string } | { ok: false; error: string };

export interface ListenOpts {
	lang: string;
	/** Finish after this many ms without new speech, once something was heard (default 2000). */
	silenceMs?: number;
	/** Partial text while the user speaks. */
	onInterim?: (text: string) => void;
	/**
	 * iOS mode: one session per tap, never cut with stop() or abort() (on iOS one cut session
	 * leaves every later one deaf, WebKit bug 321436). Defaults to true on iOS.
	 */
	perTap?: boolean;
	/** Give up after this many ms when nothing is heard (default 10000). */
	noSpeechMs?: number;
}

export interface ListenHandle {
	/** Finish: deliver what was heard so far. */
	stop(): void;
	/** Throw away the result: resolves `{ ok: false, error: 'aborted' }`. `reason` is logged. */
	abort(reason?: string): void;
	done: Promise<ListenOutcome>;
}

/** A function that starts listening; returns null when unsupported. Injected into the loop. */
export type ListenFn = (onInterim?: (text: string) => void) => ListenHandle | null;

let sessionCount = 0;

const textOf = (e: EventLike, from: number) => {
	let t = '';
	for (let i = from; i < e.results.length; i++) t += e.results[i][0]?.transcript ?? '';
	// Final when the newest result is final (earlier phrases of a continuous session are too).
	const last = e.results.length > from ? e.results[e.results.length - 1] : null;
	return { text: t.trim(), final: !!last?.isFinal };
};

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
	return (opts.perTap ?? isIOS()) ? listenPerTap(opts, Ctor) : listenSimple(opts, Ctor);
}

/** One recognition session per call; cut with stop() after silence. For Chrome and others. */
function listenSimple(opts: ListenOpts, Ctor: Ctor): ListenHandle {
	const id = ++sessionCount;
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
	const rec = new Ctor();

	const settle = (o: ListenOutcome, why: string) => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		say('info', `Done (${why}): ${o.ok ? `heard ${o.text.length} chars` : o.error}`);
		resolve(o);
	};
	const cut = (how: 'stop' | 'abort', why: string) => {
		say('info', `${how}() (${why})`);
		try {
			rec[how]();
		} catch {
			/* already stopped */
		}
	};
	const arm = (ms: number, why: string) => {
		clearTimeout(timer);
		timer = setTimeout(() => cut('stop', why), ms);
	};

	rec.lang = opts.lang;
	rec.continuous = false;
	rec.interimResults = true;
	rec.maxAlternatives = 1;
	// Shows in the log whether the mic delivered audio and sound at all.
	rec.onaudiostart = () => say('info', 'audio started');
	rec.onsoundstart = () => say('info', 'sound started');
	rec.onspeechstart = () => say('info', 'speech started');
	rec.onresult = (e) => {
		const r = textOf(e, 0);
		if (!r.text) return;
		if (!text) say('info', 'first words heard');
		text = r.text;
		opts.onInterim?.(text);
		arm(silenceMs, `silence ${silenceMs}ms`);
	};
	rec.onerror = (e) => {
		const code = e.error === 'audio-capture' && /muted/i.test(e.message ?? '') ? 'muted' : e.error;
		error ??= code;
		say(
			e.error === 'no-speech' || e.error === 'aborted' ? 'info' : 'warn',
			`error: ${e.error}${e.message ? ` (${e.message})` : ''}`
		);
		if (!text) settle({ ok: false, error: code }, 'browser error');
	};
	rec.onend = () => {
		say('info', 'ended');
		if (error && !text) settle({ ok: false, error }, 'browser error');
		else if (text) settle({ ok: true, text }, 'session ended');
		else settle({ ok: false, error: 'no-speech' }, 'nothing heard');
	};
	say('info', `start lang=${opts.lang} silenceMs=${silenceMs}`);
	try {
		audioForListening();
		rec.start();
		arm(noSpeechMs, `nothing heard in ${noSpeechMs}ms`);
	} catch (e) {
		say('warn', `start() threw: ${e instanceof Error ? e.message : String(e)}`);
		settle({ ok: false, error: 'failed' }, 'start failed');
	}
	return {
		stop: () => {
			clearTimeout(timer);
			cut('stop', 'stopped by user');
		},
		abort: (reason = 'app') => {
			settle({ ok: false, error: 'aborted' }, `aborted: ${reason}`);
			cut('abort', reason);
		},
		done
	};
}

/** The iOS session the browser may still be running. */
let current: { id: number; rec: RecLike; ended: boolean } | null = null;

/** iOS mode: give up if the microphone hasn't started after this long (ms). */
export const AUDIO_START_TIMEOUT_MS = 6000;

/**
 * iOS: a session only hears the user when start() runs inside a tap (sessions the app started
 * later, e.g. after the tutor spoke, stayed deaf in the 0.4.x logs). So call this straight from
 * a tap handler: it stops speech output, creates a fresh session and starts it synchronously.
 * There is no auto-restart; sessions are never cut on silence and Safari ends them by itself.
 */
function listenPerTap(opts: ListenOpts, Ctor: Ctor): ListenHandle {
	const id = ++sessionCount;
	const silenceMs = opts.silenceMs ?? 2000;
	const noSpeechMs = opts.noSpeechMs ?? 10_000;
	const t0 = Date.now();
	const say = (level: 'info' | 'warn', msg: string) =>
		log(level, 'speech', `#${id} +${Date.now() - t0}ms ${msg}`);

	let resolve!: (o: ListenOutcome) => void;
	const done = new Promise<ListenOutcome>((r) => (resolve = r));
	let settled = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let watchdog: ReturnType<typeof setTimeout> | undefined;
	let text = '';
	let error: string | null = null;

	const settle = (o: ListenOutcome, why: string) => {
		if (settled) return;
		settled = true;
		clearTimeout(timer);
		clearTimeout(watchdog);
		say('info', `Done (${why}): ${o.ok ? `heard ${o.text.length} chars` : o.error}`);
		resolve(o);
	};

	if (current && !current.ended) {
		// Two sessions at once break recognition on iOS; end the old one first.
		log('info', 'speech', `#${current.id} still running, aborting it for #${id}`);
		try {
			current.rec.abort();
		} catch {
			/* ignore */
		}
	}
	const rec = new Ctor();
	const me = { id, rec, ended: false };
	current = me;
	rec.lang = opts.lang;
	rec.continuous = false;
	rec.interimResults = true;
	rec.maxAlternatives = 1;
	rec.onstart = () => say('info', 'started');
	rec.onaudiostart = () => {
		clearTimeout(watchdog);
		say('info', 'audio started');
		// A deaf session (common on iOS) shows no error: stop waiting if no words come.
		watchdog = setTimeout(() => {
			if (!text) settle({ ok: false, error: 'no-speech' }, `no words in ${noSpeechMs}ms`);
		}, noSpeechMs);
	};
	rec.onspeechstart = () => say('info', 'speech started');
	rec.onspeechend = () => say('info', 'speech ended');
	rec.onresult = (e) => {
		const r = textOf(e, 0);
		if (!r.text) return;
		clearTimeout(watchdog);
		if (!text) say('info', 'first words heard');
		text = r.text;
		opts.onInterim?.(text);
		clearTimeout(timer);
		if (r.final) settle({ ok: true, text }, 'final result');
		else timer = setTimeout(() => settle({ ok: true, text }, `silence ${silenceMs}ms`), silenceMs);
	};
	rec.onerror = (e) => {
		const code = e.error === 'audio-capture' && /muted/i.test(e.message ?? '') ? 'muted' : e.error;
		error ??= code;
		say(
			e.error === 'no-speech' || e.error === 'aborted' ? 'info' : 'warn',
			`error: ${e.error}${e.message ? ` (${e.message})` : ''}`
		);
		// Don't wait for onend: Safari sometimes never sends it after an error.
		if (!text) settle({ ok: false, error: code }, 'browser error');
	};
	rec.onend = () => {
		me.ended = true;
		if (current === me) current = null;
		say('info', 'ended');
		if (error && !text) settle({ ok: false, error }, 'browser error');
		else if (text) settle({ ok: true, text }, 'session ended');
		else settle({ ok: false, error: 'no-speech' }, 'session ended, nothing heard');
	};
	say('info', `start lang=${opts.lang} (from a tap)`);
	try {
		audioForListening();
		rec.start();
		watchdog = setTimeout(
			() =>
				settle({ ok: false, error: 'no-audio' }, `mic not started in ${AUDIO_START_TIMEOUT_MS}ms`),
			AUDIO_START_TIMEOUT_MS
		);
	} catch (e) {
		me.ended = true;
		say('warn', `start() threw: ${e instanceof Error ? e.message : String(e)}`);
		settle({ ok: false, error: 'failed' }, 'start failed');
	}
	return {
		stop: () => {
			if (text) settle({ ok: true, text }, 'stopped by user');
			else settle({ ok: false, error: 'no-speech' }, 'stopped by user');
		},
		abort: (reason = 'app') => settle({ ok: false, error: 'aborted' }, `aborted: ${reason}`),
		done
	};
}

/** `listen` bound to options, as the hands-free loop wants it. */
export function makeListen(base: Omit<ListenOpts, 'onInterim'>): ListenFn {
	return (onInterim) => (ctor() ? listen({ ...base, onInterim }) : null);
}
