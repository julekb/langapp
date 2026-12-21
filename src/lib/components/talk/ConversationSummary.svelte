<!--
@component What a finished conversation gave: mistakes, new words to add as cards, next steps. Goes inside a `<Sheet>`.
The one button adds the chosen words and goes to Today.
-->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Notice from '#lib/components/ui/Notice.svelte';
	import {
		addWordsAsCards,
		markDuplicateWords,
		type ConversationSummary,
		type SummaryWordChoice
	} from '#lib/talk/index.js';

	let { summary, title }: { summary: ConversationSummary; title: string } = $props();

	type Row = SummaryWordChoice & { selected: boolean };
	let rows = $state<Row[]>([]);
	let ready = $state(false);
	let saving = $state(false);
	let error = $state('');

	onMount(async () => {
		try {
			const marked = await markDuplicateWords(summary.new_words);
			rows = marked.map((w) => ({ ...w, selected: !w.duplicate }));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not load the words';
		} finally {
			ready = true;
		}
	});

	const chosen = $derived(rows.filter((r) => r.selected && !r.duplicate));
	const selectedCount = $derived(chosen.length);
	const count = (n: number, what: string) =>
		n === 0 ? `No ${what}s` : `${n} ${what}${n === 1 ? '' : 's'}`;

	async function finish() {
		saving = true;
		error = '';
		try {
			if (selectedCount) await addWordsAsCards(chosen, title);
			await goto(resolve('/'));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Could not add the words';
		} finally {
			saving = false;
		}
	}
</script>

<section data-testid="summary" aria-label="Conversation summary">
	<h3>{count(summary.mistakes.length, 'mistake')}</h3>
	{#if summary.mistakes.length}
		<ul>
			{#each summary.mistakes as m, i (i)}
				<li>
					<del>{m.wrong}</del> <ins>{m.right}</ins>
					{#if m.explanation}<span class="secondary small">{m.explanation}</span>{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<h3>{count(rows.length, 'new word')}</h3>
	{#if rows.length}
		<ul>
			{#each rows as r, i (i)}
				<li>
					<label>
						<input
							type="checkbox"
							aria-label="Add word {i + 1}"
							bind:checked={r.selected}
							disabled={r.duplicate || saving}
						/>
						<span>
							{r.front} <span class="secondary">{r.back}</span>
							{#if r.example}<span class="secondary small">{r.example}</span>{/if}
							{#if r.duplicate}<span class="secondary small">already in cards</span>{/if}
						</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}

	{#if summary.next_steps.length}
		<h3>Next steps</h3>
		<ul>
			{#each summary.next_steps as s, i (i)}<li>{s}</li>{/each}
		</ul>
	{/if}

	{#if error}<Notice kind="error">{error}</Notice>{/if}
	<button type="button" class="primary full" disabled={saving || !ready} onclick={finish}>
		{selectedCount === 0
			? 'Done'
			: selectedCount === 1
				? 'Add word and finish'
				: `Add ${selectedCount} words and finish`}
	</button>
</section>

<style>
	h3 {
		font-size: 16px;
		margin: 14px 0 4px;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
		overflow-wrap: anywhere;
	}
	label {
		display: flex;
		gap: 10px;
		align-items: flex-start;
	}
	label > span {
		min-width: 0;
	}
	input {
		flex: none;
		width: 18px;
		height: 18px;
		margin: 1px 0 0;
		accent-color: var(--primary);
	}
	.small {
		display: block;
		font-size: 14px;
	}
	.full {
		width: 100%;
		margin-top: 18px;
	}
	button:disabled {
		opacity: 0.5;
	}
</style>
