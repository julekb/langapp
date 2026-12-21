<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { Topic } from '#lib/db/index.js';
	import { listNoteRows, type NoteRow } from '#lib/notes/index.js';
	import { getRepos } from '#lib/db/index.js';
	import {
		NOTE_REF_PREFIX,
		describeTalkError,
		startConversation,
		type TopicChoice
	} from '#lib/talk/index.js';

	let topics = $state<Topic[]>([]);
	let notes = $state<NoteRow[]>([]);
	let dueCount = $state(0);
	let loaded = $state(false);
	let noteId = $state('');
	let topicId = $state('');
	let custom = $state('');
	let busy = $state(false);
	let error = $state('');
	let errorSettings = $state(false);

	/** `?topic=<id>` preselects a grammar topic; `?kind=checkin` starts a check-in. */
	const requestedTopic = $derived(page.url.searchParams.get('topic'));
	const requestedKind = $derived(page.url.searchParams.get('kind'));
	let autoStarted = false;

	/**
	 * `replace` swaps this history entry for the chat, so Back skips the auto-start address.
	 * Only the automatic check-in from Today uses it; a button here keeps normal history.
	 */
	async function start(choice: TopicChoice, replace = false) {
		if (busy) return;
		busy = true;
		error = '';
		errorSettings = false;
		try {
			const conv = await startConversation(choice);
			await goto(`${resolve('/talk/chat')}?id=${encodeURIComponent(conv.id)}`, {
				replaceState: replace
			});
		} catch (e) {
			const info = describeTalkError(e);
			error = info.message;
			errorSettings = info.settings;
		} finally {
			busy = false;
		}
	}

	$effect(() => {
		(async () => {
			try {
				const repos = await getRepos();
				const [t, n, due] = await Promise.all([
					repos.topics.list(),
					listNoteRows(),
					repos.cardState.listDue(Date.now())
				]);
				topics = t;
				notes = n;
				dueCount = due.length;
				noteId = n[0]?.note.id ?? '';
				topicId = t.some((x) => x.id === requestedTopic) ? requestedTopic! : (t[0]?.id ?? '');
			} catch (e) {
				error = describeTalkError(e).message;
			} finally {
				loaded = true;
			}
		})();
	});

	$effect(() => {
		if (loaded && requestedKind === 'checkin' && !autoStarted) {
			autoStarted = true;
			start({ kind: 'checkin' }, true);
		}
	});
</script>

<div class="page">
	<div class="head">
		<h1 class="large-title">Talk</h1>
		<a class="link" href={resolve('/talk/history')}>History</a>
	</div>
	<p class="secondary">Pick what to talk about. The tutor starts the conversation.</p>

	{#if error}
		<p class="error" role="alert" data-testid="error">
			{error}
			{#if errorSettings}
				<a href={resolve('/settings')}>Open Settings</a>
			{/if}
		</p>
	{/if}

	<section>
		<h2>Vocab</h2>
		<button
			type="button"
			class="option"
			disabled={busy || dueCount === 0}
			onclick={() => start({ kind: 'vocab' })}
		>
			Due words
		</button>
		{#if loaded && dueCount === 0}<p class="hint secondary">No cards are due.</p>{/if}
		{#if notes.length}
			<div class="row">
				<select bind:value={noteId} aria-label="Class">
					{#each notes as { note } (note.id)}
						<option value={note.id}>{note.title}</option>
					{/each}
				</select>
				<button
					type="button"
					disabled={busy || !noteId}
					onclick={() => start({ kind: 'vocab', ref: NOTE_REF_PREFIX + noteId })}
				>
					Words from class
				</button>
			</div>
		{/if}
	</section>

	<section>
		<h2>Grammar</h2>
		{#if topics.length}
			<div class="row">
				<select bind:value={topicId} aria-label="Grammar topic">
					{#each topics as t (t.id)}
						<option value={t.id}>{t.name}</option>
					{/each}
				</select>
				<button
					type="button"
					disabled={busy || !topicId}
					onclick={() => start({ kind: 'grammar', ref: topicId })}
				>
					Practise
				</button>
			</div>
		{:else if loaded}
			<button type="button" class="option" disabled>Grammar topic</button>
			<p class="hint secondary">Import class notes to get grammar topics.</p>
		{/if}
	</section>

	<section>
		<h2>Last class</h2>
		<button
			type="button"
			class="option"
			disabled={busy || notes.length === 0}
			onclick={() => start({ kind: 'last_class' })}
		>
			Talk about my last class
		</button>
		{#if loaded && notes.length === 0}<p class="hint secondary">No notes yet.</p>{/if}
	</section>

	<section>
		<h2>Check-in</h2>
		<button type="button" class="option" disabled={busy} onclick={() => start({ kind: 'checkin' })}>
			Start check-in
		</button>
	</section>

	<section>
		<h2>Custom</h2>
		<label class="field">
			<span class="secondary">What do you want to practice?</span>
			<textarea rows="2" bind:value={custom} placeholder="e.g. ordering food in a restaurant"
			></textarea>
		</label>
		<button
			type="button"
			class="primary wide"
			disabled={busy || !custom.trim()}
			onclick={() => start({ kind: 'custom', ref: custom })}
		>
			Start
		</button>
	</section>
</div>

<style>
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}
	.link {
		font-weight: 600;
	}
	h2 {
		font-size: 20px;
		margin: 20px 0 8px;
	}
	.option,
	.wide {
		width: 100%;
	}
	.row {
		display: flex;
		gap: 8px;
		margin-top: 8px;
	}
	.row select {
		flex: 1;
		min-width: 0;
	}
	.hint {
		margin: 4px 0 0;
		font-size: 14px;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 8px;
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
	button:disabled {
		opacity: 0.5;
	}
	.error {
		color: var(--danger);
	}
</style>
