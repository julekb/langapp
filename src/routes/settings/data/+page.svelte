<script lang="ts">
	import { resolve } from '$app/paths';
	import { isMemoryOnly, openMainDb } from '#lib/db/index.js';
	import { cardsToCsv, downloadText, exportFileName } from '#lib/transfer/index.js';

	let error = $state('');
	let status = $state('');
	let memoryOnly = $state(false);
	let working = $state(false);

	$effect(() => {
		isMemoryOnly().then(
			(m) => (memoryOnly = m),
			() => {}
		);
	});

	async function run(job: () => Promise<void>) {
		error = '';
		status = '';
		working = true;
		try {
			await job();
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			working = false;
		}
	}

	const exportCsv = () =>
		run(async () => {
			downloadText(await cardsToCsv(await openMainDb()), exportFileName('csv'), 'text/csv');
			status = 'Cards downloaded as CSV.';
		});
</script>

<div class="page">
	<h1 class="large-title">Data</h1>

	{#if memoryOnly}
		<p role="alert" class="warn">
			This browser cannot keep data between visits, so everything is lost when you close the tab.
			Connect Google Drive in Settings to keep it.
		</p>
	{/if}
	{#if error}<p role="alert" class="error">{error}</p>{/if}
	{#if status}<p role="status" class="ok" data-testid="data-status">{status}</p>{/if}

	<section>
		<h2>Import</h2>
		<p class="secondary">Add words from a CSV or TSV file.</p>
		<a class="button" href={resolve('/import')}>Import cards</a>
	</section>

	<section>
		<h2>Export</h2>
		<p class="secondary">Save your cards as a CSV file. Reviews and notes are not in it.</p>
		<button disabled={working} onclick={exportCsv}>Download cards as CSV</button>
	</section>
</div>

<style>
	h2 {
		font-size: 20px;
		margin: 0 0 4px;
	}
	section {
		padding: 20px 0;
		border-bottom: 1px solid var(--divider);
	}
	section :global(button),
	.button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0 18px;
		min-height: 50px;
		margin: 4px 8px 4px 0;
		border-radius: 12px;
		background: var(--soft);
		color: var(--text);
		text-decoration: none;
		cursor: pointer;
	}
	section :global(button:disabled) {
		opacity: 0.4;
	}
	.warn,
	.ok {
		background: var(--soft);
		padding: 12px 16px;
		border-radius: 12px;
	}
	.error {
		color: var(--danger);
	}
</style>
