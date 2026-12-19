<script lang="ts">
	import { getRepos, isMemoryOnly } from '#lib/db/index.js';

	let count = $state<number | null>(null);
	let memoryOnly = $state<boolean | null>(null);
	let error = $state('');

	async function refresh() {
		try {
			const { cards } = await getRepos();
			count = await cards.count();
			memoryOnly = await isMemoryOnly();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		}
	}

	async function add() {
		const { cards } = await getRepos();
		const n = (count ?? 0) + 1;
		await cards.create({ front: `palabra ${n}`, back: `word ${n}` });
		await refresh();
	}

	/** For tests of the storage warning: pretend the last Drive sync was 4 days ago. */
	async function oldSync() {
		const { meta } = await getRepos();
		await meta.set('sync_last_synced_at', String(Date.now() - 4 * 24 * 60 * 60 * 1000));
		synced = true;
	}
	let synced = $state(false);

	$effect(() => {
		refresh();
	});
</script>

<main>
	<h1>Storage check</h1>
	<p>Checks that the local database works and keeps data after a reload.</p>
	{#if error}
		<p role="alert">Database error: {error}</p>
	{:else}
		<p>Cards stored: <strong data-testid="count">{count ?? '…'}</strong></p>
		<button type="button" onclick={oldSync}>Last sync 4 days ago</button>
		{#if synced}<span data-testid="old-sync-done">Set</span>{/if}
		<p data-testid="storage">
			{#if memoryOnly === null}
				Opening…
			{:else if memoryOnly}
				Memory only: data will be lost when the tab closes.
			{:else}
				Saved on this device.
			{/if}
		</p>
		<button onclick={add}>Add test card</button>
	{/if}
</main>

<style>
	main {
		padding: 24px 16px;
	}
</style>
