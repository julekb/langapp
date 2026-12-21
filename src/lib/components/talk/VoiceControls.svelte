<!--
@component The bottom bar of a chat: the page's input row (`children`), Hands-free and Voice on/off below it, and all voice logic.
The page's round button calls `mic()` straight from the tap (iPhone needs that). In hands-free the panel takes the place of the input row.
-->
<script lang="ts">
	import { onDestroy, onMount, type Snippet } from 'svelte';
	import { getRepos } from '#lib/db/index.js';
	import { getVoiceSettings, readSettings } from '#lib/settings/index.js';
	import {
		createHandsFree,
		describeSpeechError,
		findVoice,
		listen,
		makeListen,
		recognitionSupported,
		speakText,
		unlockAudio,
		wakeLock,
		checkMic,
		describeMicCheck,
		type HandsFree,
		type HandsFreeState,
		type ListenFn,
		type ListenHandle
	} from '#lib/speech/index.js';
	import { isIOS } from '#lib/platform/index.js';
	import Notice from '#lib/components/ui/Notice.svelte';

	interface Props {
		/** The tutor's latest finished reply (a new `id` means a new reply to speak). */
		reply: { id: string; text: string } | null;
		/** True while the page is sending or streaming. */
		busy: boolean;
		/** Heard text for the user to edit and send. */
		onHeard: (text: string) => void;
		/** Hands-free turn: send the text, stream the reply, return its final text. */
		respond: (text: string) => Promise<string>;
		/** Out: the browser can listen, so the page can offer the mic. */
		canListen?: boolean;
		/** Out: the mic is on for one message. */
		micListening?: boolean;
		/** The input row. */
		children: Snippet;
	}
	let {
		reply,
		busy,
		onHeard,
		respond,
		canListen = $bindable(false),
		micListening = $bindable(false),
		children
	}: Props = $props();
	const ios = isIOS();

	let canSpeak = $state(false);
	let speakOn = $state(false);
	let rate = 1;
	let silenceMs = 2000;
	let lang = 'es-ES';
	let voice: SpeechSynthesisVoice | null = null;

	let interim = $state('');
	let hfState = $state<HandsFreeState>('idle');
	let note = $state('');
	let speakAbort: AbortController | null = null;
	let micHandle: ListenHandle | null = null;
	let hf: HandsFree | null = null;
	const lock = wakeLock();
	let lastSpoken: string | null = null;
	/** The last reply read aloud to the end; hands-free reads any newer one first. */
	let fullySpoken: string | null = null;
	let destroyed = false;
	/** No-speech results in a row; after a few, check that the mic sends sound at all. */
	let deafCount = 0;
	let micChecked = false;

	/** iOS sessions are too fragile to share the mic with a level check. */
	async function onNoSpeech() {
		if (ios || micChecked || ++deafCount < 2) return;
		micChecked = true;
		const msg = describeMicCheck(await checkMic());
		if (msg && !destroyed) note = msg;
	}
	/** Counts no-speech results of a listen, resets on words. */
	function watchListen(fn: ListenFn): ListenFn {
		return (onInterim) => {
			const h = fn(onInterim);
			void h?.done.then((out) => {
				if (out.ok) deafCount = 0;
				else if (out.error === 'no-speech') void onNoSpeech();
			});
			return h;
		};
	}

	const handsFreeOn = $derived(hfState !== 'idle');
	const statusLabel = $derived(
		hfState === 'listening'
			? 'Listening'
			: hfState === 'thinking'
				? 'Thinking'
				: hfState === 'tap'
					? 'Your turn'
					: 'Speaking'
	);

	onMount(async () => {
		canListen = recognitionSupported();
		canSpeak = typeof speechSynthesis !== 'undefined';
		lastSpoken = reply?.id ?? null;
		try {
			const repos = await getRepos();
			const v = await getVoiceSettings(repos);
			lang = (await readSettings(repos)).language;
			speakOn = v.speakReplies;
			rate = v.speechRate;
			silenceMs = v.silenceMs;
			if (canSpeak) voice = await findVoice(lang);
		} catch {
			/* defaults */
		}
		if (destroyed) return;
		if (!voice) canSpeak = false;
	});

	/** Stops any spoken reply. Also called by the page when the user types. */
	export function silence() {
		speakAbort?.abort();
		speakAbort = null;
	}

	$effect(() => {
		const r = reply;
		if (!r || r.id === lastSpoken) return;
		lastSpoken = r.id;
		// Hands-free speaks through its own loop.
		if (!speakOn || !canSpeak || !voice || hf) return;
		silence();
		const ctl = new AbortController();
		speakAbort = ctl;
		void speakText(r.text, { voice, rate, signal: ctl.signal }).then(() => {
			if (!ctl.signal.aborted) fullySpoken = r.id;
		});
	});

	function toggleSpeaker() {
		speakOn = !speakOn;
		if (speakOn) unlockAudio();
		if (!speakOn) silence();
	}

	/** Starts listening, or finishes when already listening. Call it synchronously inside a tap. */
	export function mic() {
		if (micListening) {
			micHandle?.stop();
			return;
		}
		silence();
		note = '';
		interim = '';
		micListening = true;
		micHandle = listen({ lang, silenceMs, onInterim: (t) => (interim = t) });
		const h = micHandle;
		void h.done.then((out) => {
			if (micHandle !== h) return;
			micHandle = null;
			micListening = false;
			interim = '';
			if (out.ok) {
				deafCount = 0;
				onHeard(out.text);
			} else {
				note = describeSpeechError(out.error) ?? '';
				if (out.error === 'no-speech') {
					note = 'Did not hear anything. Try again, a bit closer to the mic.';
					void onNoSpeech();
				}
			}
		});
	}

	async function startHandsFree() {
		// Inside the tap: lets the tutor's voice play on iPhone.
		unlockAudio();
		silence();
		micHandle?.abort('hands-free started');
		note = '';
		interim = '';
		const loop = createHandsFree({
			listen: watchListen(makeListen({ lang, silenceMs })),
			// iPhone only hears a listen started from a tap: one session per tap, no auto-restart.
			listenOnTap: ios,
			speak: async (text, signal) => {
				if (voice) await speakText(text, { voice, rate, signal });
			},
			respond,
			onError: (code) => {
				const msg = describeSpeechError(code);
				if (msg) note = msg;
				else if (code !== 'no-speech' && code !== 'aborted') note = code;
				// Fatal errors end the loop; the state callback below cleans up.
				if (
					['not-allowed', 'service-not-allowed', 'unsupported', 'muted', 'keeps-failing'].includes(
						code
					)
				)
					stopHandsFree();
			}
		});
		hf = loop;
		loop.subscribe((s) => (hfState = s));
		loop.onInterim((t) => (interim = t));
		void lock.request();
		// Conversation mode always reads the tutor aloud, starting with the reply on screen.
		const first = reply && reply.id !== fullySpoken ? reply.text : undefined;
		if (reply) fullySpoken = reply.id;
		loop.start(first);
	}

	function stopHandsFree() {
		hf?.stop();
		hf = null;
		hfState = 'idle';
		interim = '';
		void lock.release();
	}

	// If the loop ends by itself (error), release the lock and forget it.
	$effect(() => {
		if (hfState === 'idle' && hf) {
			hf = null;
			void lock.release();
		}
	});

	onDestroy(() => {
		destroyed = true;
		silence();
		micHandle?.abort('left the chat');
		hf?.stop();
		void lock.release();
	});
</script>

<div class="bar">
	{#if note}
		<div class="note"><Notice kind="error" data-testid="voice-note">{note}</Notice></div>
	{/if}
	{#if handsFreeOn}
		<div class="hf" data-testid="hf-panel">
			<p class="status" role="status" data-testid="hf-status">{statusLabel}</p>
			<p class="interim secondary" data-testid="hf-interim">{interim}</p>
			{#if hfState === 'tap'}
				<button
					type="button"
					class="primary big talk"
					onclick={() => {
						unlockAudio();
						hf?.talk();
					}}
					data-testid="hf-talk"
				>
					Tap to talk
				</button>
			{/if}
			<button type="button" class="big" onclick={stopHandsFree} data-testid="hf-stop">Stop</button>
			{#if ios}
				<p class="secondary hint" data-testid="hf-sound-hint">
					On iPhone, tap to talk each turn. No sound? Turn up the volume.
				</p>
			{/if}
		</div>
	{:else}
		{#if micListening}
			<p class="interim secondary" data-testid="mic-interim">{interim || 'Listening…'}</p>
		{/if}
		{@render children()}
		{#if canListen || canSpeak}
			<div class="toggles">
				{#if canListen}
					<button type="button" onclick={startHandsFree} disabled={busy} data-testid="hf-start">
						Hands-free
					</button>
				{/if}
				{#if canSpeak}
					<button
						type="button"
						onclick={toggleSpeaker}
						aria-pressed={speakOn}
						data-testid="speaker"
					>
						Voice {speakOn ? 'on' : 'off'}
					</button>
				{/if}
			</div>
		{/if}
	{/if}
</div>

<style>
	.bar {
		border-top: 1px solid var(--divider);
		padding: 10px max(14px, calc((100% - 612px) / 2)) calc(10px + env(safe-area-inset-bottom));
	}
	.note :global(.notice) {
		margin: 0 0 10px;
	}
	.toggles {
		display: flex;
		justify-content: center;
		gap: 8px;
		margin-top: 6px;
	}
	.toggles button {
		padding: 0 6px;
		background: none;
		color: var(--text-secondary);
		font-size: 15px;
	}
	.hf {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
	}
	.status {
		font-size: 20px;
		font-weight: 600;
		margin: 0;
	}
	.interim {
		margin: 0 0 8px;
		min-height: 1.4em;
		text-align: center;
		overflow-wrap: anywhere;
	}
	.hint {
		margin: 0;
		font-size: 14px;
		text-align: center;
	}
	.big {
		width: 100%;
		min-height: 56px;
		font-size: 18px;
		font-weight: 600;
	}
	.talk {
		min-height: 80px;
		font-size: 20px;
	}
	button:disabled {
		opacity: 0.5;
	}
</style>
