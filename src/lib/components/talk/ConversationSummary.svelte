<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		addWordsAsCards,
		markDuplicateWords,
		type ConversationSummary,
		type SummaryWordChoice
	} from '#lib/talk/index.js';

	let { summary, title }: { summary: ConversationSummary; title: string } = $props();

	type Row = SummaryWordChoice & { selected: boolean };
	let rows = $state<Row[]>([]);
	let added = $state<number | null>(null);
	let saving = $state(false);
	let error = $state('');

	onMount(async () => {
		const marked = await markDuplicateWords(summary.new_words);
		rows = marked.map((w) => ({ ...w, selected: !w.duplicate }));
	});

	const selectedCount = $derived(rows.filter((r) => r.selected && !r.duplicate).length);

	async function add() {
		saving = true;
		error = '';
		try {
			added = await addWordsAsCards(
				rows.filter((r) => r.selected && !r.duplicate),
				title
			);
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not add the words';
		} finally {
			saving = false;
		}
	}
</script>

<section class="summary" data-testid="summary" aria-label="Conversation summary">
	<h2>Finished</h2>

	<h3>Mistakes</h3>
	{#if summary.mistakes.length === 0}
		<p class="secondary">No mistakes. Well done.</p>
	{:else}
		<ul>
			{#each summary.mistakes as m, i (i)}
				<li>
					<span class="wrong">{m.wrong}</span> → <strong>{m.right}</strong>
					<span class="secondary small">{m.explanation}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<h3>New words</h3>
	{#if rows.length === 0}
		<p class="secondary">No new words.</p>
	{:else}
		<ul class="words">
			{#each rows as r, i (i)}
				<li>
					<label>
						<input
							type="checkbox"
							aria-label="Add word {i + 1}"
							bind:checked={r.selected}
							disabled={r.duplicate || added !== null}
						/>
						<span>
							<strong>{r.front}</strong> = {r.back}
							{#if r.example}<span class="secondary small">{r.example}</span>{/if}
							{#if r.duplicate}<span class="secondary small">already in cards</span>{/if}
						</span>
					</label>
				</li>
			{/each}
		</ul>
		{#if added === null}
			<button class="primary full" disabled={saving || selectedCount === 0} onclick={add}>
				Add {selectedCount} word{selectedCount === 1 ? '' : 's'} as cards
			</button>
		{:else}
			<p data-testid="added">
				Added {added} card{added === 1 ? '' : 's'}.
				<a href={resolve('/cards')}>Open Cards</a>
			</p>
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
	{/if}

	{#if summary.next_steps.length}
		<h3>Next steps</h3>
		<ul>
			{#each summary.next_steps as s, i (i)}<li>{s}</li>{/each}
		</ul>
	{/if}
</section>

<style>
	.summary {
		overflow-y: auto;
		padding: 8px 0 16px;
		max-height: 50%;
	}
	h2 {
		font-size: 17px;
		margin: 0 0 4px;
	}
	h3 {
		font-size: 15px;
		margin: 12px 0 4px;
	}
	ul {
		margin: 0;
		padding-left: 18px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.words {
		list-style: none;
		padding: 0;
	}
	label {
		display: flex;
		gap: 8px;
		align-items: flex-start;
	}
	.small {
		display: block;
		font-size: 13px;
	}
	.wrong {
		text-decoration: line-through;
	}
	.full {
		width: 100%;
		margin-top: 8px;
	}
	.error {
		color: var(--danger);
	}
	button:disabled {
		opacity: 0.5;
	}
</style>
