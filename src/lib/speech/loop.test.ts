import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHandsFree, type HandsFreeState } from './hands-free';
import { listen, type ListenHandle, type ListenOutcome } from './listen';
import { speakText, splitSentences } from './speak-text';
import { wakeLock } from './wake-lock';

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

const tick = () => new Promise((r) => setTimeout(r, 0));

class FakeRec {
	static last: FakeRec;
	lang = '';
	continuous = false;
	interimResults = false;
	maxAlternatives = 1;
	onresult: ((e: unknown) => void) | null = null;
	onerror: ((e: { error: string }) => void) | null = null;
	onend: (() => void) | null = null;
	onaudiostart: (() => void) | null = null;
	stopped = false;
	aborted = false;
	constructor() {
		FakeRec.last = this;
	}
	start() {}
	stop() {
		this.stopped = true;
		this.onend?.();
	}
	abort() {
		this.aborted = true;
	}
	say(text: string) {
		this.onresult?.({ results: [{ 0: { transcript: text }, length: 1, isFinal: false }] });
	}
}

describe('listen', () => {
	it('reports interim text and a final result after silence', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { SpeechRecognition: FakeRec });
		const interim: string[] = [];
		const h = listen({ lang: 'es-ES', silenceMs: 500, onInterim: (t) => interim.push(t) });
		FakeRec.last.say('hola');
		FakeRec.last.say('hola amigo');
		await vi.advanceTimersByTimeAsync(600);
		expect(await h.done).toEqual({ ok: true, text: 'hola amigo' });
		expect(interim).toEqual(['hola', 'hola amigo']);
		expect(FakeRec.last.lang).toBe('es-ES');
	});
	it('gives no-speech when nothing is heard', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { SpeechRecognition: FakeRec });
		const h = listen({ lang: 'es', silenceMs: 100, noSpeechMs: 5000 });
		await vi.advanceTimersByTimeAsync(4000);
		expect(FakeRec.last.stopped).toBe(false);
		await vi.advanceTimersByTimeAsync(1100);
		expect(await h.done).toEqual({ ok: false, error: 'no-speech' });
	});
	it('iOS mode starts at once, never cuts the session, and replaces a running one', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { SpeechRecognition: FakeRec });
		const h = listen({ lang: 'es', silenceMs: 500, perTap: true });
		const first = FakeRec.last;
		expect(first.continuous).toBe(false);
		first.onaudiostart?.();
		first.say('hola');
		await vi.advanceTimersByTimeAsync(600);
		expect(await h.done).toEqual({ ok: true, text: 'hola' });
		expect(first.stopped).toBe(false);

		// A new listen while the old session still runs ends the old one first.
		const h2 = listen({ lang: 'es', perTap: true });
		expect(first.aborted).toBe(true);
		const second = FakeRec.last;
		expect(second).not.toBe(first);
		h2.abort('test');
		expect(await h2.done).toEqual({ ok: false, error: 'aborted' });
		expect(second.aborted).toBe(false);
		second.onend?.();
	});
	it('iOS mode gives up when the mic never starts', async () => {
		vi.useFakeTimers();
		vi.stubGlobal('window', { SpeechRecognition: FakeRec });
		const h = listen({ lang: 'es', perTap: true });
		await vi.advanceTimersByTimeAsync(6100);
		expect(await h.done).toEqual({ ok: false, error: 'no-audio' });
		FakeRec.last.onend?.();
	});
	it('settles on an error without waiting for onend, and reports a muted mic', async () => {
		vi.stubGlobal('window', { SpeechRecognition: FakeRec });
		const h = listen({ lang: 'es' });
		FakeRec.last.onerror?.({ error: 'audio-capture', message: 'Source is muted' } as never);
		expect(await h.done).toEqual({ ok: false, error: 'muted' });
	});
	it('stops speech output before listening', async () => {
		const cancel = vi.fn();
		vi.stubGlobal('speechSynthesis', { speaking: true, pending: false, cancel });
		vi.stubGlobal('window', { SpeechRecognition: FakeRec });
		for (const perTap of [true, false]) {
			cancel.mockClear();
			const h = listen({ lang: 'es', perTap });
			expect(cancel).toHaveBeenCalledTimes(1);
			h.abort('test');
			FakeRec.last.onend?.();
		}
	});
	it('is unsupported without recognition', async () => {
		vi.stubGlobal('window', {});
		expect(await listen({ lang: 'es' }).done).toEqual({ ok: false, error: 'unsupported' });
	});
});

describe('splitSentences', () => {
	it('splits on sentence ends and keeps Spanish punctuation', () => {
		expect(splitSentences('¡Hola! ¿Cómo estás? Muy bien.')).toEqual([
			'¡Hola!',
			'¿Cómo estás?',
			'Muy bien.'
		]);
	});
	it('splits overlong sentences at spaces', () => {
		const long = Array(50).fill('palabra').join(' ');
		const parts = splitSentences(long, 60);
		expect(parts.length).toBeGreaterThan(1);
		expect(parts.every((p) => p.length <= 60)).toBe(true);
		expect(parts.join(' ')).toBe(long);
	});
	it('handles empty text', () => {
		expect(splitSentences('  ...  ')).toEqual([]);
	});
});

function fakeSynth() {
	const spoken: string[] = [];
	const pending: SpeechSynthesisUtterance[] = [];
	const synth = {
		cancel: vi.fn(() => (pending.length = 0)),
		speak: (u: SpeechSynthesisUtterance) => {
			spoken.push(u.text);
			pending.push(u);
		}
	};
	vi.stubGlobal('speechSynthesis', synth);
	vi.stubGlobal(
		'SpeechSynthesisUtterance',
		class {
			rate = 1;
			voice: unknown;
			lang = '';
			onend: (() => void) | null = null;
			onerror: (() => void) | null = null;
			constructor(public text: string) {}
		}
	);
	return { spoken, pending, synth };
}
const voice = { lang: 'es-ES' } as SpeechSynthesisVoice;

describe('speakText', () => {
	it('speaks sentences in order and resolves at the end', async () => {
		const { spoken, pending } = fakeSynth();
		let done = false;
		const p = speakText('Uno. Dos.', { voice, rate: 0.8 }).then(() => (done = true));
		expect(spoken).toEqual(['Uno.']);
		(pending.shift() as SpeechSynthesisUtterance).onend?.(new Event('end') as never);
		await tick();
		expect(done).toBe(false);
		expect(spoken).toEqual(['Uno.', 'Dos.']);
		(pending.shift() as SpeechSynthesisUtterance).onend?.(new Event('end') as never);
		await p;
		expect(done).toBe(true);
	});
	it('can be cancelled', async () => {
		const { spoken, synth } = fakeSynth();
		const ac = new AbortController();
		const p = speakText('Uno. Dos.', { voice, signal: ac.signal });
		synth.cancel.mockClear();
		ac.abort();
		await p;
		expect(synth.cancel).toHaveBeenCalled();
		expect(spoken).toEqual(['Uno.']);
	});
	it('resolves at once without synthesis', async () => {
		vi.stubGlobal('speechSynthesis', undefined);
		vi.stubGlobal('speechSynthesis', undefined);
		await expect(speakText('Hola.', { voice })).resolves.toBeUndefined();
	});
});

function handle(outcome: ListenOutcome | 'hang') {
	let resolve!: (o: ListenOutcome) => void;
	const done = new Promise<ListenOutcome>((r) => (resolve = r));
	if (outcome !== 'hang') resolve(outcome);
	const h: ListenHandle = {
		stop: vi.fn(),
		abort: vi.fn(() => resolve({ ok: false, error: 'aborted' })),
		done
	};
	return h;
}

describe('createHandsFree', () => {
	it('loops two turns and never listens while speaking', async () => {
		const outcomes: (ListenOutcome | 'hang')[] = [
			{ ok: true, text: 'uno' },
			{ ok: true, text: 'dos' },
			'hang'
		];
		let speaking = false;
		let listenedWhileSpeaking = false;
		const replies: string[] = [];
		const hf = createHandsFree({
			listen: () => {
				if (speaking) listenedWhileSpeaking = true;
				return handle(outcomes.shift() ?? 'hang');
			},
			respond: async (t) => `re:${t}`,
			speak: async (t) => {
				speaking = true;
				await tick();
				replies.push(t);
				speaking = false;
			}
		});
		const states: HandsFreeState[] = [];
		hf.subscribe((s) => states.push(s));
		hf.start();
		await vi.waitFor(() => expect(replies).toEqual(['re:uno', 're:dos']));
		await tick();
		expect(listenedWhileSpeaking).toBe(false);
		expect(states.slice(0, 5)).toEqual(['idle', 'listening', 'thinking', 'speaking', 'listening']);
		hf.stop();
		expect(hf.state()).toBe('idle');
	});

	it('stop cancels speech and listening', async () => {
		let signal!: AbortSignal;
		const hf = createHandsFree({
			listen: () => handle({ ok: true, text: 'x' }),
			respond: async () => 'reply',
			speak: (_t, s) => {
				signal = s;
				return new Promise<void>((r) => s.addEventListener('abort', () => r()));
			}
		});
		hf.start();
		await vi.waitFor(() => expect(hf.state()).toBe('speaking'));
		hf.stop();
		expect(signal.aborted).toBe(true);
		expect(hf.state()).toBe('idle');
		await tick();
		expect(hf.state()).toBe('idle');
	});

	it('listens again on no-speech', async () => {
		const outcomes: (ListenOutcome | 'hang')[] = [{ ok: false, error: 'no-speech' }, 'hang'];
		const onError = vi.fn();
		const listenFn = vi.fn(() => handle(outcomes.shift() ?? 'hang'));
		const hf = createHandsFree({
			listen: listenFn,
			respond: async () => '',
			speak: async () => {},
			onError
		});
		hf.start();
		await vi.waitFor(() => expect(listenFn).toHaveBeenCalledTimes(2));
		expect(hf.state()).toBe('listening');
		expect(onError).not.toHaveBeenCalled();
		hf.stop();
	});

	it('speaks the first text before listening', async () => {
		const order: string[] = [];
		const hf = createHandsFree({
			listen: () => {
				order.push('listen');
				return handle('hang');
			},
			respond: async () => '',
			speak: async (t) => void order.push(`speak:${t}`)
		});
		hf.start('hola');
		await vi.waitFor(() => expect(order).toEqual(['speak:hola', 'listen']));
		hf.stop();
	});

	it('iOS: listens once from the start tap, then only from a tap, three turns in a row', async () => {
		const outcomes: ListenOutcome[] = [
			{ ok: true, text: 'uno' },
			{ ok: true, text: 'dos' },
			{ ok: true, text: 'tres' }
		];
		const listenFn = vi.fn(() => handle(outcomes.shift() ?? 'hang'));
		const spoken: string[] = [];
		const hf = createHandsFree({
			listen: listenFn,
			respond: async (t) => `re:${t}`,
			speak: async (t) => void spoken.push(t),
			listenOnTap: true
		});
		hf.start();
		expect(listenFn).toHaveBeenCalledTimes(1);
		for (const [n, word] of [
			[2, 'dos'],
			[3, 'tres']
		] as const) {
			await vi.waitFor(() => expect(hf.state()).toBe('tap'));
			// Never restarts on its own.
			await tick();
			expect(listenFn).toHaveBeenCalledTimes(n - 1);
			hf.talk();
			expect(listenFn).toHaveBeenCalledTimes(n);
			await vi.waitFor(() => expect(spoken).toContain(`re:${word}`));
		}
		await vi.waitFor(() => expect(hf.state()).toBe('tap'));
		expect(spoken).toEqual(['re:uno', 're:dos', 're:tres']);
		hf.stop();
		expect(hf.state()).toBe('idle');
	});

	it('iOS: waits for a tap after speaking the first reply and after a miss', async () => {
		const outcomes: ListenOutcome[] = [{ ok: false, error: 'no-speech' }];
		const listenFn = vi.fn(() => handle(outcomes.shift() ?? 'hang'));
		const hf = createHandsFree({
			listen: listenFn,
			respond: async () => '',
			speak: async () => {},
			listenOnTap: true
		});
		hf.start('hola');
		await vi.waitFor(() => expect(hf.state()).toBe('tap'));
		expect(listenFn).not.toHaveBeenCalled();
		hf.talk();
		await vi.waitFor(() => expect(hf.state()).toBe('tap'));
		expect(listenFn).toHaveBeenCalledTimes(1);
		hf.stop();
	});

	it('stops after repeated failures', async () => {
		const onError = vi.fn();
		const listenFn = vi.fn(() => handle({ ok: false, error: 'aborted' }));
		const hf = createHandsFree({
			listen: listenFn,
			respond: async () => '',
			speak: async () => {},
			onError,
			retryDelayMs: 1
		});
		hf.start();
		await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('keeps-failing'));
		expect(listenFn).toHaveBeenCalledTimes(3);
		await tick();
		expect(hf.state()).toBe('idle');
	});

	it('goes idle and reports a fatal error', async () => {
		const onError = vi.fn();
		const hf = createHandsFree({
			listen: () => handle({ ok: false, error: 'not-allowed' }),
			respond: async () => '',
			speak: async () => {},
			onError
		});
		hf.start();
		await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('not-allowed'));
		await tick();
		expect(hf.state()).toBe('idle');
	});

	it('reports unsupported when listen returns null', async () => {
		const onError = vi.fn();
		const hf = createHandsFree({
			listen: () => null,
			respond: async () => '',
			speak: async () => {},
			onError
		});
		hf.start();
		await tick();
		expect(onError).toHaveBeenCalledWith('unsupported');
		expect(hf.state()).toBe('idle');
	});

	it('goes idle when respond throws', async () => {
		const onError = vi.fn();
		const hf = createHandsFree({
			listen: () => handle({ ok: true, text: 'x' }),
			respond: async () => {
				throw new Error('boom');
			},
			speak: async () => {},
			onError
		});
		hf.start();
		await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('boom'));
		await tick();
		expect(hf.state()).toBe('idle');
	});
});

describe('wakeLock', () => {
	it('is a no-op when unsupported', async () => {
		vi.stubGlobal('navigator', {});
		const w = wakeLock();
		await expect(w.request()).resolves.toBeUndefined();
		await expect(w.release()).resolves.toBeUndefined();
	});
	it('requests, re-acquires on visible, and releases', async () => {
		const release = vi.fn(async () => {});
		const request = vi.fn(async () => ({ release }));
		let onVis: (() => void) | undefined;
		vi.stubGlobal('navigator', { wakeLock: { request } });
		vi.stubGlobal('document', {
			visibilityState: 'visible',
			addEventListener: (_: string, fn: () => void) => (onVis = fn),
			removeEventListener: vi.fn()
		});
		const w = wakeLock();
		await w.request();
		expect(request).toHaveBeenCalledTimes(1);
		onVis?.();
		await tick();
		expect(request).toHaveBeenCalledTimes(2);
		await w.release();
		expect(release).toHaveBeenCalled();
	});
});
