<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { updateCard } from '#lib/cards/service.js';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Notice from '#lib/components/ui/Notice.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import { openMainDb, getDeviceId, type Db } from '#lib/db/index.js';
	import { highlightWord } from '#lib/review/highlight.js';
	import {
		describeNextDue,
		gradeItem,
		loadConfig,
		loadQueues,
		nextDueAfter,
		previewFor,
		undoGrade,
		type ReviewItem
	} from '#lib/review/session.js';
	import { shuffleQueue } from '#lib/review/queues.js';
	import { requestSync } from '#lib/sync/index.js';
	import { createRepos } from '#lib/db/index.js';
	import { writeSetting, type ReviewDirection } from '#lib/settings/index.js';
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
	let cardEl = $state<HTMLElement>();
	/** The grades of this session, newest last: what Undo takes back. */
	let undoStack = $state<{ item: ReviewItem; logId: string; done: number }[]>([]);

	/** Which side is asked first. Kept as a setting, so the next review starts the same way. */
	let direction = $state<ReviewDirection>('front');
	let native = $state('en');

	// The Edit card sheet.
	let editing = $state(false);
	let draft = $state({ front: '', back: '', example: '' });
	let editError = $state('');

	const current = $derived(queue[0] ?? null);
	/** The meaning is asked and the Spanish word is the answer. */
	const flipped = $derived(current?.side === 'back');
	const nativeName = $derived(
		new Intl.DisplayNames(['en'], { type: 'language' }).of(native) ?? native
	);
	const directions = $derived<{ value: ReviewDirection; label: string; name: string }[]>([
		{
			value: 'front',
			label: `ES → ${native.toUpperCase()}`,
			name: `Spanish to ${nativeName}`
		},
		{
			value: 'back',
			label: `${native.toUpperCase()} → ES`,
			name: `${nativeName} to Spanish`
		},
		{ value: 'mixed', label: 'Mixed', name: 'Mixed' }
	]);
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
			const config = await loadConfig(db);
			retention = config.retention;
			direction = config.reviewDirection;
			native = config.nativeLanguage;
			const now = Date.now();
			queue = shuffleQueue((await loadQueues(createRepos(db), now))[direction], now);
			showCurrent();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	const isSame = (a: ReviewItem, b: ReviewItem) => a.card.id === b.card.id && a.side === b.side;

	/** When the queue is empty, the end screen says when the next card comes. */
	async function showNextDue(db: Db) {
		if (!queue.length) {
			nextText = describeNextDue(await nextDueAfter(db, Date.now(), direction), Date.now());
		}
	}

	async function setDirection(next: ReviewDirection) {
		if (!db || saving || next === direction) return;
		saving = true;
		try {
			await writeSetting(createRepos(db), 'reviewDirection', next);
			// Cards just graded Again stay in the session.
			const now = Date.now();
			const queues = await loadQueues(createRepos(db), now, {
				aheadMs: REQUEUE_WITHIN_MS
			});
			queue = shuffleQueue(queues[next], now);
			direction = next;
			showCurrent();
			await showNextDue(db);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	function showCurrent() {
		revealed = false;
		// A long card before this one may have left the area scrolled down.
		cardEl?.scrollTo(0, 0);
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
		const logId = crypto.randomUUID();
		saving = true;
		try {
			const result = await gradeItem(db, item, rating, now, performance.now() - shownAt, {
				retention,
				deviceId,
				logId
			});
			undoStack.push({ item, logId, done });
			const rest = queue.slice(1);
			const comesBack =
				(result.state.state === CardStateKind.Learning ||
					result.state.state === CardStateKind.Relearning) &&
				result.state.due - now <= REQUEUE_WITHIN_MS;
			queue = comesBack ? [...rest, { ...item, state: result.state }] : rest;
			if (!comesBack) done += 1;
			showCurrent();
			await showNextDue(db);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	/** Take back the last grade: that card is shown again, with its answer. */
	async function undo() {
		const last = undoStack.at(-1);
		if (!db || !last || saving) return;
		saving = true;
		try {
			await undoGrade(db, last.item, last.logId);
			undoStack.pop();
			// The card may be waiting further back in the queue (graded Again): move it to the front.
			queue = [last.item, ...queue.filter((q) => !isSame(q, last.item))];
			done = last.done;
			showCurrent();
			revealed = true;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	function openEdit() {
		if (!current) return;
		const { front, back, example } = current.card;
		draft = { front, back, example };
		editError = '';
		editing = true;
	}

	async function saveEdit(event: SubmitEvent) {
		event.preventDefault();
		if (!current || saving) return;
		const id = current.card.id;
		const patch = {
			front: draft.front.trim(),
			back: draft.back.trim(),
			example: draft.example.trim()
		};
		if (!patch.front || !patch.back) {
			editError = 'Front and back are required.';
			return;
		}
		saving = true;
		editError = '';
		try {
			const card = await updateCard(id, patch);
			if (!card) {
				editError = 'This card no longer exists.';
				return;
			}
			for (const q of queue) if (q.card.id === id) q.card = card;
			// Undo must not bring the old text back.
			for (const u of undoStack) if (u.item.card.id === id) u.item.card = card;
			editing = false;
		} catch (e) {
			editError = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	function close() {
		if (history.length > 1) history.back();
		else goto(resolve('/'));
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.metaKey || event.ctrlKey || event.altKey || editing) return;
		if (event.key === 'u' || event.key === 'U') {
			event.preventDefault();
			undo();
		} else if (!current) {
			return;
		} else if (event.key === ' ') {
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
</script>

<svelte:window {onkeydown} />

<div class="review">
	<header>
		<button class="close" onclick={close} aria-label="Close review">
			<Icon name="x" />
		</button>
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
			{#if current}
				<!-- The bar shows this; screen readers get the words. -->
				<span class="sr-only" data-testid="progress">{done + 1} of {total}</span>
			{/if}
			<button
				class="undo"
				onclick={undo}
				disabled={saving || undoStack.length === 0}
				aria-keyshortcuts="U"
			>
				Undo
			</button>
		{/if}
	</header>

	{#if !loading && !error}
		<div class="directions" role="group" aria-label="Review direction">
			{#each directions as d (d.value)}
				<button
					class:selected={direction === d.value}
					aria-pressed={direction === d.value}
					aria-label={d.name}
					onclick={() => setDirection(d.value)}
					disabled={saving}
				>
					{d.label}
				</button>
			{/each}
		</div>
	{/if}

	{#if loading}
		<p class="secondary center">Loading…</p>
	{:else if error}
		<Notice kind="error">Could not review: {error}</Notice>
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
		<div class="card" bind:this={cardEl} onclick={reveal}>
			<div class="content">
				<div class="word" data-testid="front">
					{flipped ? current.card.back : current.card.front}
				</div>
				<!-- The pronunciation would give the Spanish word away. -->
				{#if current.card.part_of_speech || (current.card.pronunciation && !flipped)}
					<div class="meta secondary">
						{[current.card.part_of_speech, flipped ? '' : current.card.pronunciation]
							.filter(Boolean)
							.join(' · ')}
					</div>
				{/if}
				{#if revealed}
					<div class="answer">
						<div class="meaning" class:spanish={flipped} data-testid="back">
							{flipped ? current.card.front : current.card.back}
						</div>
						{#if flipped && current.card.pronunciation}
							<div class="meta secondary">{current.card.pronunciation}</div>
						{/if}
						{#if current.card.example}
							<p class="example secondary" data-testid="example">
								{#each highlightWord(current.card.example, current.card.front) as part, i (i)}
									{#if part.bold}<strong>{part.text}</strong>{:else}{part.text}{/if}
								{/each}
							</p>
						{/if}
						{#if current.card.source}
							<p class="source secondary">{current.card.source}</p>
						{/if}
						<button class="edit secondary" onclick={openEdit} disabled={saving}>Edit card</button>
					</div>
				{/if}
			</div>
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

	<Sheet bind:open={editing} title="Edit card">
		<form onsubmit={saveEdit}>
			<input
				class="input"
				bind:value={draft.front}
				aria-label="Front"
				placeholder="Front"
				lang="es"
				autocapitalize="none"
			/>
			<input class="input" bind:value={draft.back} aria-label="Back" placeholder="Back" />
			<textarea
				class="input"
				rows="2"
				bind:value={draft.example}
				aria-label="Example"
				placeholder="Example"
				lang="es"></textarea>
			{#if editError}<Notice kind="error">{editError}</Notice>{/if}
			<button class="primary" type="submit" disabled={saving}>Save and go on</button>
		</form>
	</Sheet>
</div>

<style>
	.review {
		flex: 1;
		min-height: 0;
		width: 100%;
		max-width: 480px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		padding: 8px 16px calc(16px + env(safe-area-inset-bottom));
	}
	header {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 52px;
	}
	.close {
		flex: none;
		width: 44px;
		padding: 0;
		background: none;
		display: grid;
		place-items: center;
		margin-left: -6px;
	}
	.bar {
		flex: 1;
		height: 4px;
		background: var(--divider);
		border-radius: 2px;
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--primary);
		transition: width 0.2s;
	}
	.undo {
		flex: none;
		min-width: 44px;
		padding: 0 4px;
		background: none;
		color: var(--text-secondary);
		font-size: 15px;
	}
	.undo:disabled {
		opacity: 0.6;
		cursor: default;
	}
	.directions {
		flex: none;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 2px;
		margin-top: 4px;
		padding: 3px;
		background: var(--soft);
		border-radius: 13px;
	}
	.directions button {
		padding: 0 4px;
		border-radius: 10px;
		background: none;
		color: var(--text-secondary);
		font-size: 15px;
		font-weight: 600;
	}
	.directions .selected {
		background: var(--bg);
		color: var(--text);
		box-shadow: 0 1px 4px rgb(0 0 0 / 14%);
	}
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.card {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		text-align: center;
		cursor: pointer;
		padding: 16px 4px;
	}
	/* Centred when it fits; a long card starts at the top and scrolls. */
	.content {
		margin: auto 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		overflow-wrap: anywhere;
	}
	.word {
		max-width: 100%;
		font-size: 36px;
		font-weight: 700;
	}
	.meta {
		font-size: 15px;
	}
	.answer {
		margin-top: 18px;
		padding-top: 20px;
		border-top: 1px solid var(--divider);
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
	}
	.meaning {
		font-size: 22px;
		font-weight: 600;
	}
	.meaning.spanish {
		font-size: 28px;
	}
	.example,
	.source {
		margin: 0;
		font-size: 15px;
		white-space: pre-line;
	}
	.source {
		font-size: 14px;
	}
	.edit {
		padding: 0 16px;
		background: none;
		color: var(--text-secondary);
		font-size: 15px;
	}
	footer {
		padding-top: 12px;
	}
	.show {
		width: 100%;
		min-height: 60px;
	}
	.grades {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 6px;
	}
	.grades button {
		min-height: 60px;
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
	form {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	textarea {
		resize: vertical;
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
