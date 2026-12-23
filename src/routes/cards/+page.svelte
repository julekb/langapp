<script module lang="ts">
	type Filter = 'all' | 'due' | 'new';
	/** Search and filters, kept while the app is open so they survive a visit to another screen. */
	const kept: { search: string; filter: Filter; tag: string } = {
		search: '',
		filter: 'all',
		tag: ''
	};
</script>

<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		countCards,
		deleteCard,
		dueCount,
		formatDue,
		listCardRows,
		listTags,
		restoreCard,
		type CardRowData
	} from '#lib/cards/service.js';
	import Chip from '#lib/components/ui/Chip.svelte';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Row from '#lib/components/ui/Row.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';

	let rows = $state<CardRowData[]>([]);
	let tags = $state<string[]>([]);
	let total = $state(0);
	let due = $state(0);
	let search = $state(kept.search);
	let filter = $state<Filter>(kept.filter);
	let tag = $state(kept.tag);
	let loaded = $state(false);
	let error = $state('');
	let adding = $state(false);
	let pickingTag = $state(false);
	/** The card shown in the sheet. */
	let opened = $state<CardRowData | null>(null);
	let undo = $state<{ id: string; front: string } | null>(null);
	let undoTimer: ReturnType<typeof setTimeout> | undefined;
	let latest = 0;

	const shown = $derived(
		filter === 'all' ? rows : rows.filter((r) => (filter === 'due' ? r.isDue : r.isNew))
	);

	async function refresh() {
		const run = ++latest;
		try {
			const result = await Promise.all([
				listCardRows(search.trim(), tag),
				listTags(),
				countCards(),
				dueCount()
			]);
			// A newer search or tag is on its way.
			if (run !== latest) return;
			[rows, tags, total, due] = result;
			if (tag && !tags.includes(tag)) tag = '';
			error = '';
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loaded = true;
		}
	}

	$effect(() => {
		// Re-run when the search text or tag changes.
		void search;
		void tag;
		refresh();
	});

	$effect(() => {
		Object.assign(kept, { search, filter, tag });
	});

	function showAll() {
		filter = 'all';
		tag = '';
	}

	function pickTag(name: string) {
		tag = name;
		pickingTag = false;
	}

	async function remove(id: string, front: string) {
		opened = null;
		await deleteCard(id);
		clearTimeout(undoTimer);
		undo = { id, front };
		undoTimer = setTimeout(() => (undo = null), 6000);
		await refresh();
	}

	async function undoDelete() {
		if (!undo) return;
		const { id } = undo;
		clearTimeout(undoTimer);
		undo = null;
		await restoreCard(id);
		await refresh();
	}
</script>

<div class="page cards" class:has-review={due > 0}>
	<div class="head">
		<h1 class="large-title">Cards</h1>
		<button type="button" class="add" aria-label="Add words" onclick={() => (adding = true)}>
			<Icon name="plus" />
		</button>
	</div>

	<input
		class="input"
		type="search"
		placeholder={total ? `Search ${total} ${total === 1 ? 'card' : 'cards'}` : 'Search cards'}
		aria-label="Search cards"
		bind:value={search}
	/>

	<div class="chips filters">
		<Chip selected={filter === 'all' && !tag} onclick={showAll}>All</Chip>
		<Chip selected={filter === 'due'} onclick={() => (filter = 'due')}>Due</Chip>
		<Chip selected={filter === 'new'} onclick={() => (filter = 'new')}>New</Chip>
		{#if tag}
			<Chip selected class="tag" aria-label="Clear tag {tag}" onclick={() => (tag = '')}>
				<span class="name">{tag}</span> ✕
			</Chip>
		{:else}
			<Chip aria-haspopup="dialog" onclick={() => (pickingTag = true)}>Tag ▾</Chip>
		{/if}
	</div>

	{#if total > 1}
		<a class="duplicates" href={resolve('/cards/duplicates')}>Find duplicates</a>
	{/if}

	{#if error}
		<p role="alert">Could not load cards: {error}</p>
	{:else if loaded && shown.length === 0}
		<p class="secondary">
			{total ? 'No cards match.' : 'No cards yet. Add your first card.'}
		</p>
	{:else}
		<ul>
			{#each shown as row (row.card.id)}
				<li>
					<Row
						title={row.card.front}
						sub={row.card.back}
						trailing={row.isDue ? 'Due' : formatDue(row)}
						aria-haspopup="dialog"
						onclick={() => (opened = row)}
					/>
				</li>
			{/each}
		</ul>
	{/if}

	{#if due > 0}
		<div class="bar">
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the review screen (T6) is not a typed route yet -->
			<a class="review" href="{resolve('/')}review" data-testid="review-button">
				Review {due}
				{due === 1 ? 'card' : 'cards'}
			</a>
		</div>
	{/if}

	{#if undo}
		<Toast message="Deleted “{undo.front}”" action="Undo" onaction={undoDelete} />
	{/if}
</div>

<Sheet bind:open={adding} title="Add words">
	<Row title="New card" sub="Type one word" href={resolve('/cards/edit')} />
	<Row
		title="From class notes"
		sub="Paste text or a Google Doc link"
		href={resolve('/notes/import')}
	/>
	<Row title="From a file" sub="CSV with many words" href={resolve('/import')} />
	<Row title="Your notes" sub="Notes and topics you saved" href={resolve('/notes')} />
</Sheet>

<Sheet bind:open={pickingTag} title="Choose a tag">
	{#each tags as name (name)}
		<Row title={name} chevron={false} onclick={() => pickTag(name)} />
	{:else}
		<p class="secondary">No tags yet. You can add tags when you edit a card.</p>
	{/each}
</Sheet>

<Sheet open={!!opened} title={opened?.card.front ?? ''} onclose={() => (opened = null)}>
	{#if opened}
		{@const card = opened.card}
		<p class="meaning">{card.back}</p>
		{#if card.example}<p class="example secondary" lang="es">{card.example}</p>{/if}
		<Row title="Edit" href="{resolve('/cards/edit')}?id={card.id}" />
		<Row title="Delete card" danger chevron={false} onclick={() => remove(card.id, card.front)} />
	{/if}
</Sheet>

<style>
	.cards {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
	}
	.has-review {
		/* The button's bar is the bottom spacing. */
		padding-bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom));
		--toast-offset: 74px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 14px;
	}
	h1.large-title {
		margin: 0;
	}
	.add {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 46px;
		height: 46px;
		padding: 0;
		border-radius: 50%;
		background: var(--primary);
		color: var(--primary-text);
	}
	input {
		flex: none;
	}
	.filters {
		margin: 10px 0 4px;
	}
	.duplicates {
		align-self: flex-start;
		display: flex;
		align-items: center;
		min-height: 44px;
		font-size: 15px;
		color: var(--text-secondary);
	}
	.filters :global(.tag) {
		display: flex;
		align-items: center;
		gap: 6px;
		max-width: 100%;
	}
	.name {
		min-width: 0;
		max-width: 14em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		/* Keeps a focused row clear of the button and tab bar. */
		scroll-margin-bottom: calc(var(--tabbar-height) + 80px);
	}
	.bar {
		position: sticky;
		bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom));
		margin-top: auto;
		padding: 12px 0;
		background: var(--bg);
	}
	.review {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 50px;
		border-radius: 12px;
		background: var(--primary);
		color: var(--primary-text);
		font-weight: 600;
		text-decoration: none;
	}
	.meaning,
	.example {
		margin: 8px 0;
		overflow-wrap: anywhere;
		white-space: pre-line;
	}
</style>
