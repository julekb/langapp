<script lang="ts">
	import { onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { openMainDb, getDeviceId, type Db } from '#lib/db/index.js';
	import {
		describeNextDue,
		gradeItem,
		loadConfig,
		loadSession,
		nextDueAfter,
		previewFor,
		type ReviewItem
	} from '#lib/review/session.js';
	import { requestSync } from '#lib/sync/index.js';
	import { createRepos } from '#lib/db/index.js';
	import { logWarn } from '#lib/debug/log.js';
	import { readSettings } from '#lib/settings/index.js';
	import {
		compareSpeech,
		describeSpeechError,
		findVoice,
		listen,
		recognitionSupported,
		speak,
		stopSpeaking,
		type CompareResult,
		type ListenHandle
	} from '#lib/speech/index.js';
	import { CardStateKind, type IntervalPreview, type Rating } from '#lib/srs/index.js';

	/** A card that was just graded Again/Hard and comes back within this time stays in the session. */
	const REQUEUE_WITHIN_MS = 20 * 60_000;
	const GRADES: { rating: Rating; label: string }[] = [
		{ rating: 1, label: 'Again' },
		{ rating: 2, label: 'Hard' },
		{ rating: 3, label: 'Good' },
		{ rating: 4, label: 'Easy' }
	];

	let db: Db | null = null;
	let retention: number | undefined;
	let deviceId = '';

	let loading = $state(true);
	let error = $state('');
	let queue = $state<ReviewItem[]>([]);
	let done = $state(0);
	let revealed = $state(false);
	let saving = $state(false);
	let previews = $state<IntervalPreview[]>([]);
	let nextText = $state('');
	let shownAt = 0;

	// Listen and Say it. Both are hidden when the browser lacks support.
	let lang = 'es-ES';
	let voice = $state<SpeechSynthesisVoice | null>(null);
	let canSay = $state(false);
	let speaking = $state(false);
	let listening = $state(false);
	let heard = $state<{ text: string; result: CompareResult } | null>(null);
	let speechNote = $state('');
	let noteShown = false;
	let listener: ListenHandle | null = null;

	const current = $derived(queue[0] ?? null);
	const total = $derived(done + queue.length);
	const finished = $derived(!loading && !error && queue.length === 0 && done > 0);
	const empty = $derived(!loading && !error && queue.length === 0 && done === 0);

	$effect(() => {
		if (finished) requestSync();
	});

	async function start() {
		try {
			db = await openMainDb();
			deviceId = await getDeviceId();
			retention = (await loadConfig(db)).retention;
			queue = await loadSession(db, Date.now());
			showCurrent();
			lang = (await readSettings(createRepos(db))).language;
			canSay = recognitionSupported();
			// Not awaited: voices can load late. The card shows now, Listen is added when one is found.
			findVoice(lang).then(
				(v) => (voice = v),
				(e) => logWarn('speech', `No voice for Listen: ${e}`)
			);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	function resetSpeech(reason: string) {
		stopSpeaking();
		listener?.abort(reason);
		listener = null;
		speaking = false;
		listening = false;
		heard = null;
	}

	function play() {
		if (!current || !voice) return;
		speaking = true;
		speak(current.card.front, voice, () => (speaking = false));
	}

	/** Called straight from the tap: iPhone only hears a session started inside it, so no await. */
	function sayIt() {
		if (!current || listening) return;
		const expected = current.card.front;
		stopSpeaking();
		speaking = false;
		heard = null;
		listening = true;
		const handle = listen({ lang });
		listener = handle;
		void handle.done.then((out) => {
			// A later card or tap has taken over.
			if (listener !== handle) return;
			listener = null;
			listening = false;
			if (out.ok) {
				heard = { text: out.text, result: compareSpeech(expected, out.text, lang) };
			} else if (out.error !== 'no-speech' && out.error !== 'aborted' && !noteShown) {
				// Recognition often fails on iPhone Safari; say so once.
				noteShown = true;
				speechNote = noteFor(out.error);
			}
		});
	}

	function noteFor(code: string): string {
		if (code === 'not-allowed' || code === 'service-not-allowed') {
			return 'Say it needs microphone and speech recognition access.';
		}
		// The iOS mute bug has its own fix (restart the app), so say that one in full.
		if (code === 'muted') return describeSpeechError(code)!;
		return 'Speech recognition is not working in this browser.';
	}

	function showCurrent() {
		resetSpeech('next card');
		revealed = false;
		shownAt = performance.now();
		previews = queue[0] ? previewFor(queue[0], Date.now(), retention) : [];
	}

	function reveal() {
		if (!current || revealed) return;
		revealed = true;
		// Refresh the previews so they are relative to the moment of the answer.
		previews = previewFor(current, Date.now(), retention);
	}

	async function grade(rating: Rating) {
		if (!db || !current || !revealed || saving) return;
		const item = current;
		const now = Date.now();
		saving = true;
		try {
			const result = await gradeItem(db, item, rating, now, performance.now() - shownAt, {
				retention,
				deviceId
			});
			const rest = queue.slice(1);
			const comesBack =
				(result.state.state === CardStateKind.Learning ||
					result.state.state === CardStateKind.Relearning) &&
				result.state.due - now <= REQUEUE_WITHIN_MS;
			queue = comesBack ? [...rest, { card: item.card, state: result.state }] : rest;
			if (!comesBack) done += 1;
			if (queue.length === 0) {
				resetSpeech('review finished');
				nextText = describeNextDue(await nextDueAfter(db, Date.now()), Date.now());
			} else {
				showCurrent();
			}
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	function close() {
		if (history.length > 1) history.back();
		else goto(resolve('/'));
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.metaKey || event.ctrlKey || event.altKey || !current) return;
		if (event.key === ' ') {
			if (!revealed) {
				event.preventDefault();
				reveal();
			}
		} else if (revealed && ['1', '2', '3', '4'].includes(event.key)) {
			event.preventDefault();
			grade(Number(event.key) as Rating);
		}
	}

	$effect(() => {
		start();
	});

	onDestroy(() => resetSpeech('left review'));
</script>

<svelte:window {onkeydown} />

<div class="review">
	<header>
		<button class="close" onclick={close} aria-label="Close review">
			<svg
				viewBox="0 0 24 24"
				width="24"
				height="24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
				aria-hidden="true"
			>
				<path d="M6 6l12 12M18 6L6 18" />
			</svg>
		</button>
		{#if current}
			<span class="count" data-testid="progress">{done + 1} of {total}</span>
		{/if}
	</header>
	{#if current || finished}
		<div
			class="bar"
			role="progressbar"
			aria-label="Review progress"
			aria-valuemin="0"
			aria-valuemax={total}
			aria-valuenow={done}
		>
			<div class="fill" style:width="{total ? (done / total) * 100 : 0}%"></div>
		</div>
	{/if}

	{#if loading}
		<p class="secondary center">Loading…</p>
	{:else if error}
		<p role="alert" class="center">Could not review: {error}</p>
	{:else if empty}
		<section class="center end" data-testid="empty">
			<h1>Nothing to review</h1>
			<p class="secondary">No cards are due right now.</p>
			<a class="button primary" href={resolve('/')}>Back to Today</a>
		</section>
	{:else if finished}
		<section class="center end" data-testid="finished">
			<h1>Done for now</h1>
			<p>
				You reviewed <strong data-testid="reviewed-count">{done}</strong>
				{done === 1 ? 'card' : 'cards'}.
			</p>
			<p class="secondary" data-testid="next-due">{nextText}</p>
			<a class="button primary" href={resolve('/')}>Back to Today</a>
		</section>
	{:else if current}
		<!-- Keyboard users use the Show answer button or Space. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="card" onclick={reveal}>
			<div class="word" data-testid="front">{current.card.front}</div>
			{#if current.card.part_of_speech || current.card.pronunciation}
				<div class="meta secondary">
					{[current.card.part_of_speech, current.card.pronunciation].filter(Boolean).join(' · ')}
				</div>
			{/if}
			{#if voice || canSay}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="speech" onclick={(e) => e.stopPropagation()}>
					<div class="speech-buttons">
						{#if voice}
							<button onclick={play} disabled={speaking}>
								{speaking ? 'Playing…' : 'Listen'}
							</button>
						{/if}
						{#if canSay}
							<button onclick={sayIt} disabled={listening}>
								{listening ? 'Listening…' : 'Say it'}
							</button>
						{/if}
					</div>
					{#if heard}
						<p class="heard" data-testid="heard">
							Heard:
							{#each heard.result.expected as m, i (i)}
								<span class:miss={!m.ok} data-ok={m.ok}>{m.word}</span>
							{/each}
							{#each heard.result.extra as w, i (i)}
								<span class="miss extra">{w}</span>
							{/each}
						</p>
						{#if heard.result.exact}
							<p class="secondary small">Matches.</p>
						{:else}
							<p class="secondary small">Marked words were heard differently: “{heard.text}”.</p>
						{/if}
					{/if}
					{#if speechNote}
						<p class="secondary small" role="status">{speechNote}</p>
					{/if}
				</div>
			{/if}
			{#if revealed}
				<div class="answer">
					<div class="meaning" data-testid="back">{current.card.back}</div>
					{#if current.card.example}
						<p class="example secondary">{current.card.example}</p>
					{/if}
					{#if current.card.source}
						<p class="source secondary">{current.card.source}</p>
					{/if}
				</div>
			{/if}
		</div>

		<footer>
			{#if revealed}
				<div class="grades">
					{#each GRADES as g, i (g.rating)}
						<button
							class:primary={g.rating === 3}
							onclick={() => grade(g.rating)}
							disabled={saving}
							aria-keyshortcuts={String(g.rating)}
						>
							<span class="grade-label">{g.label}</span>
							<span class="interval">{previews[i]?.label ?? ''}</span>
						</button>
					{/each}
				</div>
			{:else}
				<button class="primary show" onclick={reveal} aria-keyshortcuts="Space">Show answer</button>
			{/if}
		</footer>
	{/if}
</div>

<style>
	.review {
		max-width: 480px;
		margin: 0 auto;
		min-height: calc(100dvh - var(--tabbar-height) - env(safe-area-inset-bottom));
		display: flex;
		flex-direction: column;
		padding: 8px 20px 24px;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 48px;
	}
	.close {
		width: 44px;
		background: none;
		display: grid;
		place-items: center;
		margin-left: -10px;
	}
	.count {
		color: var(--text-secondary);
		font-size: 15px;
	}
	.bar {
		height: 3px;
		background: var(--divider);
		border-radius: 2px;
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--primary);
		transition: width 0.2s;
	}
	.card {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		text-align: center;
		gap: 8px;
		cursor: pointer;
		padding: 24px 0;
	}
	.word {
		font-size: 40px;
		font-weight: 700;
		overflow-wrap: anywhere;
	}
	.meta {
		font-size: 17px;
	}
	.speech {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		margin-top: 12px;
		cursor: default;
	}
	.speech-buttons {
		display: flex;
		gap: 8px;
	}
	.speech-buttons button {
		min-height: 44px;
		padding: 0 20px;
		border-radius: 12px;
	}
	.heard {
		margin: 0;
		font-size: 17px;
	}
	.miss {
		color: var(--danger);
		text-decoration: underline;
	}
	.small {
		font-size: 14px;
		margin: 0;
	}
	.answer {
		margin-top: 24px;
		padding-top: 24px;
		border-top: 1px solid var(--divider);
		width: 100%;
	}
	.meaning {
		font-size: 22px;
		font-weight: 600;
	}
	.example {
		font-size: 17px;
		margin: 12px 0 0;
	}
	.source {
		font-size: 14px;
		margin: 12px 0 0;
	}
	footer {
		padding-top: 16px;
	}
	.show {
		width: 100%;
		min-height: 56px;
	}
	.grades {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 8px;
	}
	.grades button {
		min-height: 56px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		padding: 0 4px;
	}
	.grade-label {
		font-weight: 600;
	}
	.interval {
		font-size: 12px;
		opacity: 0.7;
	}
	.center {
		text-align: center;
	}
	.end {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		gap: 4px;
	}
	.end h1 {
		font-size: 28px;
		margin: 0 0 8px;
	}
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 50px;
		padding: 0 24px;
		border-radius: 12px;
		text-decoration: none;
		margin-top: 16px;
	}
	.button.primary {
		background: var(--primary);
		color: var(--primary-text);
	}
</style>
