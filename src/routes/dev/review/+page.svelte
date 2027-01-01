<script lang="ts">
	import { getRepos } from '#lib/db/index.js';
	import { createInitialState } from '#lib/srs/index.js';

	let summary = $state('');

	async function seed() {
		const { cards, cardState } = await getRepos();
		const now = Date.now();
		// New cards are asked newest first, so palabra 1 is added last.
		for (let i = 3; i >= 1; i--) {
			const card = await cards.create({
				front: `palabra ${i}`,
				back: `word ${i}`,
				part_of_speech: 'noun',
				example: `Ejemplo ${i}`,
				source: 'From your class on 16 Dec'
			});
			await cardState.save({ card_id: card.id, side: 'front', ...createInitialState(now) });
		}
		await refresh();
	}

	async function refresh() {
		const { cardState, reviewLogs, cards } = await getRepos();
		const states = await cardState.listAll();
		const all = await cards.list();
		const logs = (await Promise.all(all.map((c) => reviewLogs.listByCard(c.id)))).flat();
		summary = JSON.stringify({
			cards: all.length,
			logs: logs.length,
			reviewed: states.filter((s) => s.reps === 1).length
		});
	}

	$effect(() => {
		refresh();
	});
</script>

<main>
	<h1>Review test data</h1>
	<button onclick={seed}>Seed 3 cards</button>
	<p data-testid="summary">{summary}</p>
</main>

<style>
	main {
		padding: 24px 16px;
	}
</style>
