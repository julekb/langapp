<script lang="ts">
	import { resolve } from '$app/paths';
	import { isMemoryOnly, openDbFromBytes, openMainDb } from '#lib/db/index.js';
	import {
		backupFileName,
		cardsToCsv,
		downloadBytes,
		downloadText,
		inspectBackup,
		restoreBackup,
		type BackupSummary
	} from '#lib/transfer/index.js';

	let error = $state('');
	let status = $state('');
	let memoryOnly = $state(false);
	let pending = $state<{ bytes: Uint8Array; name: string; summary: BackupSummary } | null>(null);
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

	const exportDb = () =>
		run(async () => {
			const bytes = await (await openMainDb()).exportBytes();
			downloadBytes(bytes, backupFileName('sqlite'), 'application/vnd.sqlite3');
			status = 'Backup downloaded.';
		});

	const exportCsv = () =>
		run(async () => {
			downloadText(await cardsToCsv(await openMainDb()), backupFileName('csv'), 'text/csv');
			status = 'Cards downloaded as CSV.';
		});

	async function pickBackup(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		pending = null;
		await run(async () => {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const summary = await inspectBackup(bytes, openDbFromBytes);
			pending = { bytes, name: file.name, summary };
		});
	}

	const confirmRestore = () =>
		run(async () => {
			if (!pending) return;
			const done = await restoreBackup(await openMainDb(), pending.bytes, openDbFromBytes);
			status = `Restored ${done.cards} cards and ${done.reviewLogs} reviews.`;
			pending = null;
		});
</script>

<div class="page">
	<h1 class="large-title">Data</h1>

	{#if memoryOnly}
		<p role="alert" class="warn">
			This browser cannot keep data between visits, so everything is lost when you close the tab.
			Download a backup before you leave.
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
		<p class="secondary">
			The backup file holds all cards, schedules and reviews. The CSV holds the cards only.
		</p>
		<button class="primary" disabled={working} onclick={exportDb}>Download backup</button>
		<button disabled={working} onclick={exportCsv}>Download cards as CSV</button>
	</section>

	<section>
		<h2>Restore a backup</h2>
		<p class="secondary">
			Brings your cards, schedules, notes and conversations back to what the backup file holds. If
			you sync with Google Drive, your other devices follow at their next sync. Download a backup
			first if you want to keep what is here now.
		</p>
		<label class="button" class:disabled={working}>
			Choose backup file
			<input
				type="file"
				accept=".sqlite,.sqlite3,.db,application/vnd.sqlite3"
				onchange={pickBackup}
				hidden
			/>
		</label>

		{#if pending}
			<div class="confirm" role="alertdialog" aria-labelledby="confirm-title">
				<p id="confirm-title">
					<strong>Replace your data with this backup?</strong>
				</p>
				<p data-testid="confirm-summary">
					{pending.name} has {pending.summary.cards}
					{pending.summary.cards === 1 ? 'card' : 'cards'} and {pending.summary.reviewLogs}
					{pending.summary.reviewLogs === 1 ? 'review' : 'reviews'}. Cards, notes and conversations
					that are not in it will be removed, here and on your other devices when they sync. Your
					review history is kept.
				</p>
				<button class="primary" disabled={working} onclick={confirmRestore}>Replace my data</button>
				<button disabled={working} onclick={() => (pending = null)}>Cancel</button>
			</div>
		{/if}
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
	section :global(button.primary) {
		background: var(--primary);
		color: var(--primary-text);
	}
	.disabled,
	section :global(button:disabled) {
		opacity: 0.4;
	}
	.confirm {
		margin-top: 16px;
		padding: 16px;
		border: 1px solid var(--divider);
		border-radius: 12px;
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
