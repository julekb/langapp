<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { getAiProvider, isAiError } from '#lib/ai/index.js';
	import { markDuplicates } from '#lib/cards/duplicates.js';
	import { getRepos } from '#lib/db/index.js';
	import { docs, isGoogleError, parseDocId } from '#lib/google/index.js';
	import {
		NOTES_IMPORT_SCHEMA,
		approveImport,
		buildNotesImportMessage,
		buildNotesImportSystem,
		joinNotesText,
		noteSourceFor,
		type ImportedTopic,
		type NotesImportResult
	} from '#lib/notes/index.js';
	import { readSettings } from '#lib/settings/index.js';

	interface WordRow {
		front: string;
		back: string;
		part_of_speech: string;
		example: string;
		duplicate: boolean;
		selected: boolean;
	}
	interface TopicRow extends ImportedTopic {
		selected: boolean;
	}

	let text = $state('');
	let instructions = $state('');
	let docLink = $state('');
	/** The doc link the notes text was fetched from (null when typed or pasted). */
	let fetchedLink = $state<string | null>(null);
	let fetching = $state(false);
	let loading = $state(false);
	let saving = $state(false);
	let error = $state('');
	/** Google needs a tap to (re)grant Doc access: the fetch button becomes Reconnect. */
	let needsReconnect = $state(false);
	let title = $state('');
	let words = $state<WordRow[]>([]);
	let topics = $state<TopicRow[]>([]);
	let reviewing = $state(false);

	const wordCount = $derived(words.filter((w) => w.selected).length);
	const topicCount = $derived(topics.filter((t) => t.selected).length);

	async function runImport() {
		if (!text.trim() || loading) return;
		loading = true;
		error = '';
		try {
			const repos = await getRepos();
			const [settings, ai, existing] = await Promise.all([
				readSettings(repos),
				getAiProvider(repos),
				repos.cards.list()
			]);
			const result = await ai.complete<NotesImportResult>({
				task: 'notesImport',
				system: buildNotesImportSystem({
					nativeLanguage: settings.nativeLanguage,
					targetLanguage: settings.language,
					level: settings.level,
					instructions
				}),
				messages: [{ role: 'user', content: buildNotesImportMessage(text) }],
				schema: NOTES_IMPORT_SCHEMA
			});
			title = result.title;
			words = markDuplicates(
				result.words,
				existing.map((c) => c.front)
			).map((w) => ({ ...w, selected: !w.duplicate }));
			topics = result.topics.map((t) => ({ ...t, selected: true }));
			reviewing = true;
		} catch (e) {
			error = isAiError(e) ? e.message : e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	/** Called from the tap on "Fetch doc": the Google popup needs the user gesture. */
	async function fetchDoc() {
		if (fetching) return;
		const id = parseDocId(docLink);
		if (!id) {
			error = 'That is not a Google Doc link. Paste the full link from the browser address bar.';
			return;
		}
		fetching = true;
		error = '';
		needsReconnect = false;
		try {
			const fetched = await docs.fetchDocText(id);
			if (!fetched.trim()) {
				error = 'That Doc is empty.';
				return;
			}
			text = joinNotesText(text, fetched);
			fetchedLink = docLink.trim();
		} catch (e) {
			needsReconnect = isGoogleError(e, 'auth-needed');
			error = e instanceof Error ? e.message : String(e);
		} finally {
			fetching = false;
		}
	}

	async function approve() {
		saving = true;
		error = '';
		try {
			await approveImport({
				title,
				text,
				source: noteSourceFor(fetchedLink),
				words: words
					.filter((w) => w.selected && w.front.trim() && w.back.trim())
					// Ticking a word flagged "already in cards" means: add it anyway.
					.map((w) => ({ ...w, allowDuplicate: w.duplicate })),
				topics: topics.filter((t) => t.selected && t.name.trim())
			});
			await goto(resolve('/notes'));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			saving = false;
		}
	}
</script>

<div class="page">
	<a class="back" href={resolve('/cards')}>Cards</a>
	<h1 class="large-title">Import notes</h1>

	{#if error}
		<p role="alert" class="error">{error}</p>
	{/if}

	{#if !reviewing}
		<p class="secondary">
			Paste your class notes or fetch a Google Doc. Claude suggests cards and grammar topics for you
			to review.
		</p>
		<label class="field">
			<span>Google Doc link (optional)</span>
			<input
				type="url"
				inputmode="url"
				bind:value={docLink}
				placeholder="https://docs.google.com/document/d/…"
			/>
		</label>
		<button class="fetch" disabled={!docLink.trim() || fetching} onclick={fetchDoc}>
			{fetching ? 'Fetching…' : needsReconnect ? 'Reconnect and fetch' : 'Fetch doc'}
		</button>
		<label class="field">
			<span>Notes</span>
			<textarea rows="10" bind:value={text} placeholder="Paste your class notes here"></textarea>
		</label>
		<label class="field">
			<span>Instructions for Claude (optional)</span>
			<textarea
				rows="3"
				bind:value={instructions}
				placeholder="For example: only add verbs, use short example sentences"></textarea>
		</label>
		<button class="primary full" disabled={!text.trim() || loading} onclick={runImport}>
			{loading ? 'Importing…' : 'Import'}
		</button>
	{:else}
		<label class="field">
			<span>Title</span>
			<input type="text" bind:value={title} />
		</label>

		<h2>Words ({wordCount})</h2>
		{#if words.length === 0}
			<p class="secondary">No words found.</p>
		{/if}
		<ul class="items">
			{#each words as w, i (i)}
				<li>
					<input type="checkbox" aria-label="Include word {i + 1}" bind:checked={w.selected} />
					<div class="edit">
						<input type="text" aria-label="Front {i + 1}" bind:value={w.front} />
						<input type="text" aria-label="Back {i + 1}" bind:value={w.back} />
						{#if w.duplicate}
							<span class="dup">already in cards</span>
						{/if}
					</div>
				</li>
			{/each}
		</ul>

		<h2>Topics ({topicCount})</h2>
		{#if topics.length === 0}
			<p class="secondary">No topics found.</p>
		{/if}
		<ul class="items">
			{#each topics as t, i (i)}
				<li>
					<input type="checkbox" aria-label="Include topic {i + 1}" bind:checked={t.selected} />
					<div class="edit">
						<input type="text" aria-label="Topic name {i + 1}" bind:value={t.name} />
						<span class="secondary small">{t.summary}</span>
					</div>
				</li>
			{/each}
		</ul>

		<button class="primary full" disabled={saving} onclick={approve}>
			{saving ? 'Saving…' : 'Approve'}
		</button>
		<button class="full link" disabled={saving} onclick={() => (reviewing = false)}>
			Back to notes text
		</button>
	{/if}
</div>

<style>
	.back {
		color: var(--text-secondary);
		text-decoration: none;
	}
	h2 {
		font-size: 20px;
		margin: 24px 0 8px;
	}
	.small {
		font-size: 14px;
	}
	.field {
		display: block;
		margin: 16px 0;
	}
	.field > span {
		display: block;
		font-size: 14px;
		color: var(--text-secondary);
		margin-bottom: 6px;
	}
	textarea,
	input[type='text'],
	input[type='url'] {
		width: 100%;
		font: inherit;
		min-height: 44px;
		padding: 10px 12px;
		border: 1px solid var(--divider);
		border-radius: 12px;
		background: var(--bg);
		color: var(--text);
		box-sizing: border-box;
	}
	.fetch {
		min-height: 44px;
		min-width: 44px;
		padding: 0 16px;
		font: inherit;
		border: 1px solid var(--divider);
		border-radius: 12px;
		background: var(--bg);
		color: var(--text);
	}
	.items {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.items li {
		display: flex;
		gap: 12px;
		align-items: flex-start;
		padding: 10px 0;
		border-bottom: 1px solid var(--divider);
	}
	.items input[type='checkbox'] {
		width: 24px;
		height: 24px;
		margin-top: 10px;
		flex: none;
	}
	.edit {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.dup {
		font-size: 13px;
		color: var(--text-secondary);
	}
	.full {
		width: 100%;
		margin-top: 24px;
		font-size: 17px;
	}
	.link {
		background: none;
		color: var(--text-secondary);
		margin-top: 8px;
	}
	button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.error {
		color: var(--danger);
	}
</style>
