<!--
@component "Your words" on Today: the total, new this week, and a bar with the known, learning and new words.
-->
<script lang="ts">
	import type { VocabStats } from '#lib/today/vocab.js';

	let { stats }: { stats: VocabStats } = $props();
</script>

<div data-testid="words-card">
	<p class="head">
		<strong>
			<span data-testid="words-total">{stats.total}</span>
			{stats.total === 1 ? 'word' : 'words'}
		</strong>
		<span class="secondary">
			· <span data-testid="words-added">{stats.addedThisWeek}</span> new this week
		</span>
	</p>
	<!-- The numbers below say the same in text. -->
	<div class="bar" aria-hidden="true">
		{#if stats.known}<span class="known" style:flex-grow={stats.known}></span>{/if}
		{#if stats.learning}<span class="learning" style:flex-grow={stats.learning}></span>{/if}
		{#if stats.newCount}<span class="new" style:flex-grow={stats.newCount}></span>{/if}
	</div>
	<p class="counts secondary">
		<span data-testid="words-known">{stats.known}</span> known ·
		<span data-testid="words-learning">{stats.learning}</span> learning ·
		<span data-testid="words-new">{stats.newCount}</span> new
	</p>
</div>

<style>
	.head {
		margin: 4px 0 12px;
		font-size: 16px;
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 8px;
	}
	.bar span {
		/* A very small share still shows. */
		flex-basis: 4px;
		border-radius: 4px;
	}
	.known {
		background: var(--text);
	}
	.learning {
		background: var(--text-secondary);
	}
	.new {
		background: var(--divider);
	}
	.counts {
		margin: 6px 0 0;
		font-size: 13px;
	}
</style>
