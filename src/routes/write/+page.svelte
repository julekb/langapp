<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { isAiError } from '#lib/ai/index.js';
	import type { Topic, WritingAttempt } from '#lib/db/index.js';
	import {
		checkAnswer,
		deleteAttempt,
		EXERCISE_KINDS,
		generateExercise,
		isExerciseKind,
		KIND_LABELS,
		listRecentAttempts,
		listTopics,
		readFeedback,
		type Correction,
		type ExerciseKind
	} from '#lib/writing/index.js';

	let kind = $state<ExerciseKind>('free');
	let topicId = $state('');
	let topics = $state<Topic[]>([]);
	let recent = $state<WritingAttempt[]>([]);
	let prompt = $state('');
	let answer = $state('');
	let correction = $state<Correction | null>(null);
	let busy = $state<'' | 'exercise' | 'check'>('');
	let error = $state('');

	/** `?topic=<id>` from Today. Changes when another topic link is opened while on /write. */
	let requestedTopic = $derived(page.url.searchParams.get('topic'));
	let appliedTopic: string | null = null;

	const message = (e: unknown) =>
		isAiError(e) ? e.message : e instanceof Error ? e.message : String(e);

	/** Preselects the requested topic once per request, if it exists. */
	function applyRequestedTopic() {
		const id = requestedTopic;
		if (!id || id === appliedTopic || !topics.some((t) => t.id === id)) return;
		appliedTopic = id;
		topicId = id;
	}

	async function refresh() {
		try {
			[topics, recent] = await Promise.all([listTopics(), listRecentAttempts(10)]);
			applyRequestedTopic();
		} catch (e) {
			error = message(e);
		}
	}

	$effect(() => {
		refresh();
	});

	// Runs on arrival and again whenever ?topic= changes while already on /write.
	$effect(() => {
		void requestedTopic;
		appliedTopic = null;
		untrack(applyRequestedTopic);
	});

	async function remove(id: string) {
		error = '';
		try {
			await deleteAttempt(id);
			await refresh();
		} catch (e) {
			error = message(e);
		}
	}

	async function newExercise() {
		busy = 'exercise';
		error = '';
		try {
			const topic = topics.find((t) => t.id === topicId) ?? null;
			const ex = await generateExercise(kind, topic);
			prompt = ex.prompt;
			answer = '';
			correction = null;
		} catch (e) {
			error = message(e);
		} finally {
			busy = '';
		}
	}

	async function check() {
		if (!prompt || !answer.trim()) return;
		busy = 'check';
		error = '';
		try {
			const res = await checkAnswer(kind, prompt, answer.trim());
			correction = res.correction;
			await refresh();
		} catch (e) {
			error = message(e);
		} finally {
			busy = '';
		}
	}

	const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

	function summary(a: WritingAttempt): string {
		const fb = readFeedback(a.feedback);
		if (!fb) return '';
		if (fb.ok) return 'Correct';
		const n = fb.mistakes.length;
		return `${n} ${n === 1 ? 'mistake' : 'mistakes'}`;
	}
	const kindLabel = (k: string) => (isExerciseKind(k) ? KIND_LABELS[k] : k);
</script>

<div class="page">
	<h1 class="large-title">Write</h1>

	<div class="kinds" role="group" aria-label="Exercise type">
		{#each EXERCISE_KINDS as k (k)}
			<button
				type="button"
				class:active={kind === k}
				aria-pressed={kind === k}
				onclick={() => (kind = k)}
			>
				{KIND_LABELS[k]}
			</button>
		{/each}
	</div>

	{#if topics.length}
		<label class="field">
			<span class="secondary">Topic (optional)</span>
			<select bind:value={topicId}>
				<option value="">Any topic</option>
				{#each topics as t (t.id)}
					<option value={t.id}>{t.name}</option>
				{/each}
			</select>
		</label>
	{/if}

	<button
		type="button"
		class="primary wide"
		disabled={busy !== ''}
		onclick={newExercise}
		data-testid="new-exercise"
	>
		{busy === 'exercise' ? 'Creating...' : 'New exercise'}
	</button>

	{#if error}
		<p class="error" role="alert" data-testid="error">{error}</p>
	{/if}

	{#if prompt}
		<section class="exercise" aria-label="Exercise">
			<p class="prompt" data-testid="prompt">{prompt}</p>
			<label class="field">
				<span class="secondary">Your answer</span>
				<textarea rows="4" bind:value={answer} data-testid="answer"></textarea>
			</label>
			<button
				type="button"
				class="primary wide"
				disabled={busy !== '' || !answer.trim()}
				onclick={check}
				data-testid="check"
			>
				{busy === 'check' ? 'Checking...' : 'Check'}
			</button>
		</section>
	{/if}

	{#if correction}
		<section class="result" aria-label="Correction" data-testid="correction">
			<h2>{correction.ok ? 'Correct' : 'Corrected'}</h2>
			<p class="corrected" data-testid="corrected">{correction.corrected}</p>
			{#if correction.mistakes.length}
				<ul class="mistakes">
					{#each correction.mistakes as m, i (i)}
						<li>
							<span><del>{m.wrong}</del> <ins>{m.right}</ins></span>
							<span class="secondary">{m.explanation}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if correction.tip}
				<p class="tip"><strong>Tip:</strong> {correction.tip}</p>
			{/if}
		</section>
	{/if}

	<h2>Recent</h2>
	{#if recent.length === 0}
		<p class="secondary">No attempts yet.</p>
	{:else}
		<ul class="recent" data-testid="recent">
			{#each recent as a (a.id)}
				<li>
					<span class="kind">{kindLabel(a.kind)}</span>
					<span class="secondary">{dateFormat.format(a.created_at)}</span>
					<span class="count">{summary(a)}</span>
					<button
						type="button"
						class="delete"
						aria-label="Delete {kindLabel(a.kind)} attempt from {dateFormat.format(a.created_at)}"
						onclick={() => remove(a.id)}
					>
						<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
							<path
								d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"
								fill="none"
								stroke="currentColor"
								stroke-width="1.5"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.kinds {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		margin-bottom: 12px;
	}
	.kinds button.active {
		background: var(--primary);
		color: var(--primary-text);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 12px;
	}
	select,
	textarea {
		font: inherit;
		border-radius: 12px;
		border: 0;
		background: var(--soft);
		padding: 10px 12px;
		color: var(--text);
		min-height: 44px;
	}
	textarea {
		resize: vertical;
	}
	.wide {
		width: 100%;
	}
	button:disabled {
		opacity: 0.5;
	}
	.error {
		color: #b3261e;
	}
	.exercise,
	.result {
		margin-top: 16px;
	}
	.prompt {
		font-size: 17px;
		white-space: pre-wrap;
		background: var(--soft);
		border-radius: 12px;
		padding: 12px;
	}
	h2 {
		font-size: 20px;
		margin: 20px 0 8px;
	}
	.corrected {
		font-size: 17px;
		white-space: pre-wrap;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.mistakes li {
		display: flex;
		flex-direction: column;
		padding: 8px 0;
		border-bottom: 1px solid var(--divider);
	}
	ins {
		text-decoration: none;
		font-weight: 600;
	}
	.recent li {
		display: flex;
		gap: 8px;
		align-items: center;
		min-height: 44px;
		border-bottom: 1px solid var(--divider);
	}
	.kind {
		font-weight: 600;
		flex: 1;
	}
	.count {
		min-width: 80px;
		text-align: right;
	}
	.delete {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--text-secondary);
	}
</style>
