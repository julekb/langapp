<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Conversation } from '#lib/db/index.js';
	import {
		deleteConversation,
		listConversations,
		TOPIC_LABELS,
		isTopicKind
	} from '#lib/talk/index.js';

	let items = $state<Conversation[]>([]);
	let loaded = $state(false);
	let error = $state('');

	const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
	const label = (c: Conversation) =>
		c.title || (isTopicKind(c.topic_kind) ? TOPIC_LABELS[c.topic_kind] : 'Conversation');

	async function refresh() {
		try {
			items = await listConversations();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loaded = true;
		}
	}

	$effect(() => {
		refresh();
	});

	async function remove(id: string) {
		error = '';
		try {
			await deleteConversation(id);
			await refresh();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}
</script>

<div class="page">
	<div class="head">
		<h1 class="large-title">History</h1>
		<a class="link" href={resolve('/talk')}>New chat</a>
	</div>

	{#if error}<p class="error" role="alert">{error}</p>{/if}

	{#if loaded && items.length === 0}
		<p class="secondary">No conversations yet.</p>
	{:else}
		<ul data-testid="history">
			{#each items as c (c.id)}
				<li>
					<a class="open" href={`${resolve('/talk/chat')}?id=${encodeURIComponent(c.id)}`}>
						<span class="title">{label(c)}</span>
						<span class="secondary">{dateFormat.format(c.updated_at)}</span>
					</a>
					<button
						type="button"
						class="delete"
						aria-label="Delete {label(c)}"
						onclick={() => remove(c.id)}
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
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}
	.link {
		font-weight: 600;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		min-height: 52px;
		border-bottom: 1px solid var(--divider);
	}
	.open {
		flex: 1;
		display: flex;
		flex-direction: column;
		padding: 8px 0;
		color: inherit;
		text-decoration: none;
		min-width: 0;
	}
	.title {
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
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
	.error {
		color: var(--danger);
	}
</style>
