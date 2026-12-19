/** Listening with interim results and a silence timeout. */
import { log } from '../debug/log';
import { isIOS } from '../platform/index';
import { lastOutputEnded, speakCue, waitForQuietOutput, waitForVisible } from './audio-gap';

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

export { isIOS };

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
	/**
	 * Gentle mode: a short phrase to say before a new session when nothing was spoken just
	 * before (e.g. "¿Sí?"). On iOS, sessions that start right after speech output hear the user.
	 */
	cue?: string;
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
let consumerCount = 0;

/** Say the cue before a new session unless speech output ended this recently (ms). */
export const CUE_AFTER_MS = 1500;
/** Pause between the end of the cue and starting recognition (ms). */
export const AFTER_CUE_MS = 350;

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
	return (opts.gentle ?? isIOS()) ? listenGentle(opts, Ctor) : listenSimple(opts, Ctor);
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
	rec.onresult = (e) => {
		const r = textOf(e, 0);
		if (!r.text) return;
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

interface Consumer {
	id: number;
	/** Results before this index belong to an earlier listen. */
	offset: number;
	/** Transcript of the session when this listen joined (Safari may grow one result). */
	base: string;
	text: string;
	timer?: ReturnType<typeof setTimeout>;
	settle(o: ListenOutcome, why: string): void;
	onResult(text: string, final: boolean): void;
}

interface Session {
	id: number;
	t0: number;
	rec: RecLike;
	ended: boolean;
	resultCount: number;
	/** Whole transcript so far. */
	transcript: string;
	consumer: Consumer | null;
	say(level: 'info' | 'warn', msg: string): void;
}

/** The recognition session the browser is running (gentle mode). Never cut, only joined. */
let current: Session | null = null;
/** A session that has heard nothing for this long is treated as stuck and not joined (ms). */
export const MAX_SILENT_SESSION_MS = 120_000;
/** Read through a function so TypeScript doesn't narrow it across awaits. */
const running = (): Session | null => current;
const joinable = (s: Session | null): s is Session =>
	!!s && !s.ended && (s.resultCount > 0 || Date.now() - s.t0 < MAX_SILENT_SESSION_MS);

function startSession(opts: ListenOpts, Ctor: Ctor): Session {
	const id = ++sessionCount;
	const t0 = Date.now();
	const rec = new Ctor();
	const session: Session = {
		id,
		t0,
		rec,
		ended: false,
		resultCount: 0,
		transcript: '',
		consumer: null,
		say: (level, msg) => log(level, 'speech', `#${id} +${Date.now() - t0}ms ${msg}`)
	};
	const { say } = session;
	rec.lang = opts.lang;
	// One long session: on iOS, sessions after the first often stay deaf (WebKit bug 321436).
	rec.continuous = true;
	rec.interimResults = true;
	rec.maxAlternatives = 1;
	rec.onstart = () => say('info', 'started');
	rec.onaudiostart = () => say('info', 'audio started');
	rec.onspeechstart = () => say('info', 'speech started');
	rec.onspeechend = () => say('info', 'speech ended');
	rec.onresult = (e) => {
		session.resultCount = e.results.length;
		const all = textOf(e, 0);
		session.transcript = all.text;
		const c = session.consumer;
		if (!c) return;
		// Prefer cutting off what was said before this listen joined; fall back to result index.
		const r =
			c.base && all.text.startsWith(c.base)
				? { text: all.text.slice(c.base.length).replace(/^[\s,.;:]+/, ''), final: all.final }
				: textOf(e, c.offset);
		if (r.text) c.onResult(r.text, r.final);
	};
	rec.onerror = (e) => {
		const code = e.error === 'audio-capture' && /muted/i.test(e.message ?? '') ? 'muted' : e.error;
		say(
			e.error === 'no-speech' || e.error === 'aborted' ? 'info' : 'warn',
			`error: ${e.error}${e.message ? ` (${e.message})` : ''}`
		);
		const c = session.consumer;
		// Don't wait for onend: Safari sometimes never sends it after an error.
		if (c && !c.text) c.settle({ ok: false, error: code }, 'browser error');
	};
	rec.onend = () => {
		session.ended = true;
		if (current === session) current = null;
		say('info', 'ended');
		const c = session.consumer;
		if (c) {
			if (c.text) c.settle({ ok: true, text: c.text }, 'session ended');
			else c.settle({ ok: false, error: 'no-speech' }, 'session ended, nothing heard');
		}
	};
	say('info', `start lang=${opts.lang}`);
	current = session;
	try {
		rec.start();
	} catch (e) {
		session.ended = true;
		current = null;
		say('warn', `start() threw: ${e instanceof Error ? e.message : String(e)}`);
	}
	return session;
}

/**
 * iOS: never cut a session with stop() or abort() (one cut leaves later sessions deaf, WebKit bug
 * 321436) and never start one while another runs. A listen joins the running session if there is
 * one; otherwise it starts a new one right after speech output (saying `cue` first if needed).
 */
function listenGentle(opts: ListenOpts, Ctor: Ctor): ListenHandle {
	const silenceMs = opts.silenceMs ?? 2000;
	const cid = ++consumerCount;
	const t0 = Date.now();
	const say = (level: 'info' | 'warn', msg: string) =>
		log(level, 'speech', `listen ${cid} +${Date.now() - t0}ms ${msg}`);
	let resolve!: (o: ListenOutcome) => void;
	const done = new Promise<ListenOutcome>((r) => (resolve = r));
	let settled = false;
	let session: Session | null = null;

	const consumer: Consumer = {
		id: cid,
		offset: 0,
		base: '',
		text: '',
		settle(o, why) {
			if (settled) return;
			settled = true;
			clearTimeout(consumer.timer);
			if (session?.consumer === consumer) session.consumer = null;
			say('info', `Done (${why}): ${o.ok ? `heard ${o.text.length} chars` : o.error}`);
			resolve(o);
		},
		onResult(text, final) {
			if (!consumer.text) say('info', 'first words heard');
			consumer.text = text;
			opts.onInterim?.(text);
			clearTimeout(consumer.timer);
			if (final) consumer.settle({ ok: true, text }, 'final result');
			else
				consumer.timer = setTimeout(
					() => consumer.settle({ ok: true, text: consumer.text }, `silence ${silenceMs}ms`),
					silenceMs
				);
		}
	};

	void (async () => {
		await waitForVisible();
		if (settled) return;
		if (joinable(running())) {
			session = running()!;
			consumer.offset = session.resultCount;
			consumer.base = session.transcript;
			session.consumer?.settle({ ok: false, error: 'aborted' }, 'replaced by a new listen');
			session.consumer = consumer;
			say('info', `joined running session #${session.id}`);
			return;
		}
		await waitForQuietOutput();
		if (opts.cue && Date.now() - lastOutputEnded() > CUE_AFTER_MS) {
			say('info', `saying cue "${opts.cue}" first`);
			await speakCue(opts.cue, opts.lang);
			await new Promise((r) => setTimeout(r, AFTER_CUE_MS));
		}
		// Another listen may have started a session while we waited.
		if (settled) return;
		if (joinable(running())) {
			session = running()!;
			consumer.offset = session.resultCount;
			consumer.base = session.transcript;
			session.consumer?.settle({ ok: false, error: 'aborted' }, 'replaced by a new listen');
		} else {
			const stuck = running();
			if (stuck && !stuck.ended) stuck.say('warn', 'looks stuck, starting a new session');
			session = startSession(opts, Ctor);
			if (session.ended) {
				consumer.settle({ ok: false, error: 'failed' }, 'start failed');
				return;
			}
		}
		session.consumer = consumer;
		say('info', `listening on session #${session.id}`);
	})();

	return {
		stop: () => {
			if (consumer.text) consumer.settle({ ok: true, text: consumer.text }, 'stopped by user');
			else consumer.settle({ ok: false, error: 'no-speech' }, 'stopped by user');
		},
		abort: (reason = 'app') =>
			consumer.settle({ ok: false, error: 'aborted' }, `aborted: ${reason}`),
		done
	};
}

/** `listen` bound to options, as the hands-free loop wants it. */
export function makeListen(base: Omit<ListenOpts, 'onInterim'>): ListenFn {
	return (onInterim) => (ctor() ? listen({ ...base, onInterim }) : null);
}
