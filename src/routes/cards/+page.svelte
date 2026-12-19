<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		deleteCard,
		dueCount,
		formatDue,
		listCardRows,
		listTags,
		restoreCard,
		type CardRowData
	} from '#lib/cards/service.js';

	let rows = $state<CardRowData[]>([]);
	let tags = $state<string[]>([]);
	let due = $state<number | null>(null);
	let search = $state('');
	let tag = $state('');
	let loaded = $state(false);
	let error = $state('');
	let undo = $state<{ id: string; front: string } | null>(null);
	let undoTimer: ReturnType<typeof setTimeout> | undefined;

	async function refresh() {
		try {
			[rows, tags, due] = await Promise.all([
				listCardRows(search.trim(), tag),
				listTags(),
				dueCount()
			]);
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

	async function remove(id: string, front: string) {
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

<div class="page">
	<div class="head">
		<h1 class="large-title">Cards</h1>
		<span class="actions">
			<a class="add" href={resolve('/import')}>Import</a>
			<a class="add" href={resolve('/notes/import')}>Import notes</a>
			<a class="add" href={resolve('/cards/edit')}>Add card</a>
		</span>
	</div>

	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the review screen (T6) is not a typed route yet -->
	<a class="review primary" href="{resolve('/')}review" data-testid="review-button">
		Review{due ? ` · ${due} due` : ''}
	</a>

	<div class="filters">
		<input type="search" placeholder="Search cards" aria-label="Search cards" bind:value={search} />
		{#if tags.length}
			<select aria-label="Filter by tag" bind:value={tag}>
				<option value="">All tags</option>
				{#each tags as t (t)}
					<option value={t}>{t}</option>
				{/each}
			</select>
		{/if}
	</div>

	{#if error}
		<p role="alert">Could not load cards: {error}</p>
	{:else if loaded && rows.length === 0}
		<p class="secondary">
			{search || tag ? 'No cards match.' : 'No cards yet. Add your first card.'}
		</p>
	{:else}
		<ul>
			{#each rows as row (row.card.id)}
				<li>
					<a class="row" href="{resolve('/cards/edit')}?id={row.card.id}">
						<span class="text">
							<span class="front">{row.card.front}</span>
							<span class="back">{row.card.back}</span>
						</span>
						<span class="due">{formatDue(row)}</span>
						<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
							<path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" />
						</svg>
					</a>
					<button
						class="delete"
						aria-label="Delete {row.card.front}"
						onclick={() => remove(row.card.id, row.card.front)}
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

{#if undo}
	<div class="toast" role="status">
		<span>Deleted “{undo.front}”</span>
		<button onclick={undoDelete}>Undo</button>
	</div>
{/if}

<style>
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}
	.add {
		font-weight: 600;
		text-decoration: none;
		padding: 10px 0 10px 12px;
	}
	.review {
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 12px;
		min-height: 50px;
		text-decoration: none;
		font-weight: 600;
		background: var(--primary);
		color: var(--primary-text);
		margin: 8px 0 16px;
	}
	.filters {
		display: flex;
		gap: 8px;
		margin-bottom: 8px;
	}
	input,
	select {
		font: inherit;
		min-height: 44px;
		border-radius: 12px;
		border: 0;
		background: var(--soft);
		padding: 0 12px;
		color: var(--text);
	}
	input {
		flex: 1;
		min-width: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		border-bottom: 1px solid var(--divider);
	}
	.row {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 64px;
		text-decoration: none;
	}
	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.front {
		font-weight: 600;
		font-size: 17px;
	}
	.back {
		color: var(--text-secondary);
		font-size: 15px;
	}
	.front,
	.back {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.due {
		color: var(--text-secondary);
		font-size: 13px;
		white-space: nowrap;
	}
	.row svg {
		color: var(--chevron);
	}
	.delete {
		width: 44px;
		background: none;
		color: var(--text-secondary);
	}
	.toast {
		position: fixed;
		left: 16px;
		right: 16px;
		bottom: calc(var(--tabbar-height) + 12px + env(safe-area-inset-bottom));
		max-width: 448px;
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 4px 8px 4px 16px;
		border-radius: 12px;
		background: var(--primary);
		color: var(--primary-text);
	}
	.toast button {
		background: none;
		color: var(--primary-text);
		font-weight: 600;
		padding: 0 12px;
	}
</style>
