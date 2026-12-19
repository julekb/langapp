<script lang="ts">
	import { areaPath, type VocabStats } from '#lib/today/vocab.js';

	let { stats }: { stats: VocabStats } = $props();

	const W = 318;
	const H = 72;
	const max = $derived(Math.max(1, ...stats.growth.map((g) => g.all)));
	const allArea = $derived(
		areaPath(
			stats.growth.map((g) => g.all),
			max,
			W,
			H
		)
	);
	const knownArea = $derived(
		areaPath(
			stats.growth.map((g) => g.known),
			max,
			W,
			H
		)
	);
	const first = $derived(stats.growth[0]);
	const label = $derived(
		`Words grew from ${first?.all ?? 0} to ${stats.total} over ${stats.growth.length} weeks; known words from ${first?.known ?? 0} to ${stats.known}`
	);
</script>

<div class="card" data-testid="words-card">
	<div class="head">
		<div class="col">
			<span class="total" data-testid="words-total">{stats.total}</span>
			<span class="secondary">{stats.total === 1 ? 'word' : 'words'} in your deck</span>
		</div>
		<div class="col end">
			<span class="added" data-testid="words-added">+{stats.addedThisWeek}</span>
			<span class="small secondary">this week</span>
		</div>
	</div>
	<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" role="img" aria-label={label}>
		<path d={allArea} fill="var(--chevron)" />
		<path d={knownArea} fill="var(--text)" />
		<line x1="0" y1={H - 0.5} x2={W} y2={H - 0.5} stroke="#d1d1d6" stroke-width="1" />
	</svg>
	<div class="axis small secondary">
		<span>{stats.growth.length} weeks ago</span><span>Now</span>
	</div>
	<div class="stages">
		<div class="col">
			<span class="count">
				<span class="dot known"></span><span data-testid="words-known">{stats.known}</span>
			</span>
			<span class="small secondary">Known</span>
		</div>
		<div class="col">
			<span class="count">
				<span class="dot learning"></span><span data-testid="words-learning">{stats.learning}</span>
			</span>
			<span class="small secondary">Learning</span>
		</div>
		<div class="col">
			<span class="count">
				<span class="dot new"></span><span data-testid="words-new">{stats.newCount}</span>
			</span>
			<span class="small secondary">New</span>
		</div>
	</div>
</div>
<p class="legend small secondary">Dark area: known words. Grey: all words in your deck.</p>

<style>
	.card {
		display: flex;
		flex-direction: column;
		padding: 16px;
		border-radius: 16px;
		background: var(--soft);
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
	}
	.col {
		display: flex;
		flex-direction: column;
	}
	.end {
		align-items: flex-end;
	}
	.total {
		font-size: 40px;
		font-weight: 700;
		line-height: 1.1;
	}
	.added {
		font-size: 20px;
		font-weight: 700;
	}
	.small {
		font-size: 13px;
	}
	svg {
		display: block;
		width: 100%;
		height: 72px;
		margin-top: 12px;
	}
	.axis {
		display: flex;
		justify-content: space-between;
		margin-top: 4px;
	}
	.stages {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--divider);
	}
	.count {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 17px;
		font-weight: 700;
	}
	.dot {
		width: 9px;
		height: 9px;
		border-radius: 2px;
	}
	.dot.known {
		background: var(--text);
	}
	.dot.learning {
		background: #8e8e93;
	}
	.dot.new {
		background: var(--chevron);
	}
	.legend {
		margin: 8px 0 0;
	}
</style>
