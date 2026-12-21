<script lang="ts">
	import { resolve } from '$app/paths';
	import { existingFronts } from '#lib/cards/add.js';
	import { getRepos, openMainDb } from '#lib/db/index.js';
	import {
		FIELD_LABELS,
		IMPORT_FIELDS,
		buildPreview,
		detectDelimiter,
		guessMapping,
		looksLikeHeader,
		parseDelimited,
		saveImport,
		type ColumnMapping,
		type ImportField
	} from '#lib/transfer/index.js';

	let text = $state('');
	let tag = $state('');
	let hasHeader = $state(false);
	let mapping = $state<ColumnMapping>([]);
	let existing = $state<string[]>([]);
	let saving = $state(false);
	let error = $state('');
	let doneMessage = $state('');

	const rows = $derived(text.trim() ? parseDelimited(text) : []);
	const preview = $derived(
		rows.length ? buildPreview(rows, { hasHeader, mapping, existingFronts: existing, tag }) : null
	);
	const canSave = $derived(!!preview && preview.cards.length > 0 && !saving);
	const hasFront = $derived(mapping.includes('front'));
	const hasBack = $derived(mapping.includes('back'));

	$effect(() => {
		(async () => {
			try {
				existing = await existingFronts(await openMainDb());
			} catch (e) {
				error = e instanceof Error ? e.message : String(e);
			}
		})();
	});

	function setText(value: string) {
		text = value;
		doneMessage = '';
		const parsed = value.trim() ? parseDelimited(value) : [];
		hasHeader = looksLikeHeader(parsed);
		mapping = guessMapping(parsed, hasHeader);
	}

	function toggleHeader() {
		mapping = guessMapping(rows, hasHeader);
	}

	function setField(col: number, value: string) {
		const field = (value || null) as ImportField | null;
		mapping = mapping.map((f, i) => (i === col ? field : field && f === field ? null : f));
	}

	async function onFile(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		error = '';
		try {
			setText(await file.text());
		} catch {
			error = 'Could not read that file.';
		}
	}

	async function save() {
		if (!preview) return;
		const { cards, duplicates } = preview;
		saving = true;
		error = '';
		try {
			const db = await openMainDb();
			const n = await saveImport(db, cards);
			existing = await existingFronts(db);
			await getRepos();
			doneMessage = `Added ${n} ${n === 1 ? 'card' : 'cards'}.${duplicates ? ` Skipped ${duplicates} already in your cards.` : ''}`;
			text = '';
			mapping = [];
			hasHeader = false;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			saving = false;
		}
	}

	const delimiterName = $derived(
		{ '\t': 'tab', ',': 'comma', ';': 'semicolon' }[detectDelimiter(text)]
	);
</script>

<div class="page">
	<a class="back" href={resolve('/cards')}>Cards</a>
	<h1 class="large-title">Import cards</h1>
	<p class="secondary">
		Add many words at once from a CSV or TSV file, or paste them below. Each row is one card.
	</p>

	{#if doneMessage}
		<p role="status" class="done" data-testid="import-done">{doneMessage}</p>
	{/if}
	{#if error}
		<p role="alert" class="error">{error}</p>
	{/if}

	<label class="file">
		<span>Choose a file</span>
		<input
			type="file"
			accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
			onchange={onFile}
		/>
	</label>

	<label class="field">
		<span>Or paste text</span>
		<textarea
			rows="6"
			value={text}
			oninput={(e) => setText(e.currentTarget.value)}
			placeholder="hola, hello"></textarea>
	</label>

	{#if preview}
		<p class="secondary small">Detected a {delimiterName}-separated list.</p>

		<label class="check">
			<input type="checkbox" bind:checked={hasHeader} onchange={toggleHeader} />
			First row is a header
		</label>

		<h2>Columns</h2>
		<ul class="columns">
			{#each mapping as field, col (col)}
				<li>
					<label>
						<span class="sample">
							Column {col + 1}: {rows[hasHeader ? 1 : 0]?.[col] || rows[0]?.[col] || ''}
						</span>
						<select value={field ?? ''} onchange={(e) => setField(col, e.currentTarget.value)}>
							<option value="">Ignore</option>
							{#each IMPORT_FIELDS as f (f)}
								<option value={f}>{FIELD_LABELS[f]}</option>
							{/each}
						</select>
					</label>
				</li>
			{/each}
		</ul>

		<label class="field">
			<span>Tag for all imported cards (optional)</span>
			<input type="text" bind:value={tag} placeholder="class-2026-12-16" />
		</label>

		<h2>Preview</h2>
		{#if !hasFront || !hasBack}
			<p role="alert" class="error">Choose a column for Front and a column for Back.</p>
		{/if}
		<p data-testid="preview-summary">
			{preview.totalRows}
			{preview.totalRows === 1 ? 'row' : 'rows'} read.
			<strong>{preview.cards.length} will be added</strong>{#if preview.duplicates},
				{preview.duplicates} skipped as duplicates{/if}{#if preview.invalid.length},
				{preview.invalid.length} skipped with a missing front or back{/if}.
		</p>

		{#if preview.cards.length}
			<ul class="list" data-testid="preview-list">
				{#each preview.cards.slice(0, 5) as card, i (i)}
					<li><strong>{card.front}</strong><span class="secondary">{card.back}</span></li>
				{/each}
			</ul>
			{#if preview.cards.length > 5}
				<p class="secondary small">and {preview.cards.length - 5} more</p>
			{/if}
		{/if}

		{#if preview.invalid.length}
			<details>
				<summary>Rows that will be skipped</summary>
				<ul class="skipped">
					{#each preview.invalid as skip (skip.row)}
						<li>Row {skip.row}: {skip.reason}</li>
					{/each}
				</ul>
			</details>
		{/if}

		<button class="primary full" disabled={!canSave} onclick={save}>
			{saving
				? 'Adding…'
				: `Add ${preview.cards.length} ${preview.cards.length === 1 ? 'card' : 'cards'}`}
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
	.field,
	.file {
		display: block;
		margin: 16px 0;
	}
	.field > span,
	.file > span {
		display: block;
		font-size: 14px;
		color: var(--text-secondary);
		margin-bottom: 6px;
	}
	textarea,
	input[type='text'],
	select {
		width: 100%;
		font: inherit;
		min-height: 44px;
		padding: 10px 12px;
		border: 1px solid var(--divider);
		border-radius: 12px;
		background: var(--bg);
		color: var(--text);
	}
	.check {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
	}
	.columns,
	.list,
	.skipped {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.columns li {
		padding: 8px 0;
		border-bottom: 1px solid var(--divider);
	}
	.sample {
		display: block;
		font-size: 14px;
		color: var(--text-secondary);
		margin-bottom: 4px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.list li {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-height: 64px;
		border-bottom: 1px solid var(--divider);
	}
	.full {
		width: 100%;
		margin-top: 24px;
		font-size: 17px;
	}
	button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.done {
		background: var(--soft);
		padding: 12px 16px;
		border-radius: 12px;
	}
	.error {
		color: var(--danger);
	}
</style>
