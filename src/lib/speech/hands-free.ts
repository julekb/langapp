/** Hands-free conversation loop: listen, respond, speak, repeat. Independent of the UI. */
import type { ListenFn, ListenHandle } from './listen';

/** 'tap': waiting for the user to tap Talk (iOS only hears a listen started from a tap). */
export type HandsFreeState = 'idle' | 'tap' | 'listening' | 'thinking' | 'speaking';

/** Errors that end the loop. Others (network, no-speech, ...) are retried or reported softly. */
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'unsupported', 'muted']);
/** Stop after this many failed listens in a row (other than no-speech). */
export const MAX_FAILURES = 3;

export interface HandsFreeDeps {
	listen: ListenFn;
	/** Speak the reply; must resolve when done or when `signal` aborts. */
	speak: (text: string, signal: AbortSignal) => Promise<void>;
	respond: (userText: string) => Promise<string>;
	onError?: (error: string) => void;
	/** Pause between failed listens that are not no-speech, so a broken mic cannot spin (ms). */
	retryDelayMs?: number;
	/**
	 * iOS: every listen starts from a tap. After the first turn (started by the tap on
	 * Hands-free) the loop waits in 'tap' for talk(), and never restarts listening on its own.
	 */
	listenOnTap?: boolean;
}

export interface HandsFree {
	/** Start; `first` is spoken before listening (e.g. the reply on screen). */
	start(first?: string): void;
	stop(): void;
	/** Call from a tap while in 'tap': starts listening inside the tap. */
	talk(): void;
	state(): HandsFreeState;
	/** Called now and on every change; returns unsubscribe. */
	subscribe(fn: (state: HandsFreeState) => void): () => void;
	/** Partial text while listening. */
	onInterim(fn: (text: string) => void): () => void;
}

export function createHandsFree(deps: HandsFreeDeps): HandsFree {
	let state: HandsFreeState = 'idle';
	let run = 0;
	let handle: ListenHandle | null = null;
	let abort: AbortController | null = null;
	let tapResolve: ((h: ListenHandle | null) => void) | null = null;
	const subs = new Set<(s: HandsFreeState) => void>();
	const interimSubs = new Set<(t: string) => void>();

	const set = (s: HandsFreeState) => {
		if (s === state) return;
		state = s;
		for (const fn of [...subs]) fn(s);
	};
	const fail = (e: unknown) => deps.onError?.(e instanceof Error ? e.message : String(e));

	const startListen = () => deps.listen((t) => interimSubs.forEach((fn) => fn(t)));

	async function say(text: string) {
		set('speaking');
		abort = new AbortController();
		try {
			await deps.speak(text, abort.signal);
		} catch (e) {
			fail(e);
		}
		abort = null;
	}

	async function loop(id: number, first?: string) {
		const alive = () => id === run;
		let failures = 0;
		// start() runs inside the user's tap: the first listen can use it, unless something is
		// read aloud first.
		let inTap = !first?.trim();
		if (first?.trim()) await say(first);
		while (alive()) {
			if (deps.listenOnTap && !inTap) {
				set('tap');
				handle = await new Promise<ListenHandle | null>((r) => (tapResolve = r));
				tapResolve = null;
				if (!alive()) return;
			} else {
				set('listening');
				handle = startListen();
			}
			inTap = false;
			if (!handle) {
				deps.onError?.('unsupported');
				break;
			}
			const out = await handle.done;
			handle = null;
			if (!alive()) return;
			if (!out.ok) {
				if (FATAL.has(out.error)) {
					deps.onError?.(out.error);
					break;
				}
				if (out.error !== 'no-speech') {
					deps.onError?.(out.error);
					if (++failures >= MAX_FAILURES) {
						deps.onError?.('keeps-failing');
						break;
					}
					if (!deps.listenOnTap) await new Promise((r) => setTimeout(r, deps.retryDelayMs ?? 1000));
				}
				continue;
			}
			failures = 0;
			set('thinking');
			let reply: string;
			try {
				reply = await deps.respond(out.text);
			} catch (e) {
				if (!alive()) return;
				fail(e);
				break;
			}
			if (!alive()) return;
			if (reply.trim()) await say(reply);
		}
		if (alive()) set('idle');
	}

	return {
		start(first) {
			if (state !== 'idle') return;
			const id = ++run;
			void loop(id, first);
		},
		talk() {
			if (state !== 'tap' || !tapResolve) return;
			set('listening');
			tapResolve(startListen());
		},
		stop() {
			run++;
			tapResolve?.(null);
			tapResolve = null;
			abort?.abort();
			abort = null;
			handle?.abort('hands-free stopped');
			handle = null;
			set('idle');
		},
		state: () => state,
		subscribe(fn) {
			subs.add(fn);
			fn(state);
			return () => subs.delete(fn);
		},
		onInterim(fn) {
			interimSubs.add(fn);
			return () => interimSubs.delete(fn);
		}
	};
}
