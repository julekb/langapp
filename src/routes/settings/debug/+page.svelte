<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import pkg from '../../../../package.json';
	import { clearLog, formatLog, getLog, onLogChange, type LogEntry } from '#lib/debug/index.js';
	import { openMainDb } from '#lib/db/index.js';
	import { googleAuth } from '#lib/google/index.js';
	import { getSyncEngine } from '#lib/sync/index.js';
	import { downloadText } from '#lib/transfer/index.js';

	let entries = $state<LogEntry[]>([...getLog()]);
	let status = $state('');
	let extra: Record<string, string> = {};

	onMount(() => {
		const off = onLogChange(() => (entries = [...getLog()]));
		(async () => {
			extra = {
				'Installed app': String(matchMedia('(display-mode: standalone)').matches),
				Online: String(navigator.onLine),
				Google: googleAuth.status
			};
			try {
				const db = await openMainDb();
				extra['Storage'] =
					({ opfs: 'persistent (OPFS)', idb: 'IndexedDB copy', memory: 'memory only' } as const)[
						db.storage
					] + (db.fallbackReason ? ` (${db.fallbackReason})` : '');
				extra['Storage persisted'] = String(await navigator.storage?.persisted?.());
			} catch (e) {
				extra['Storage'] = `error: ${e instanceof Error ? e.message : String(e)}`;
			}
			try {
				extra['Sync'] = JSON.stringify((await getSyncEngine()).status);
			} catch (e) {
				extra['Sync'] = `error: ${e instanceof Error ? e.message : String(e)}`;
			}
		})();
		return off;
	});

	const report = () =>
		formatLog({ version: pkg.version, userAgent: navigator.userAgent, url: location.href, extra });

	async function copy() {
		try {
			await navigator.clipboard.writeText(report());
			status = 'Copied. Paste it into the chat.';
		} catch {
			status = 'Could not copy. Use Download instead.';
		}
	}

	async function share() {
		try {
			await navigator.share({ title: 'langapp debug log', text: report() });
		} catch {
			// Cancelled.
		}
	}

	function download() {
		const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
		downloadText(report(), `langapp-log-${stamp}.txt`, 'text/plain');
		status = 'Log downloaded.';
	}

	function clear() {
		clearLog();
		status = 'Log cleared.';
	}

	const time = (t: number) => new Date(t).toLocaleTimeString();
	const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
</script>

<div class="page">
	<header><a class="back" href={resolve('/settings')}>‹ Settings</a></header>
	<h1 class="large-title">Debug log</h1>
	<p class="secondary">
		The app records errors and events here (sync, Google, AI, speech, storage). Keys and tokens are
		hidden. When something goes wrong, copy or download the log and share it.
	</p>

	<div class="actions">
		<button class="primary" onclick={copy}>Copy log</button>
		{#if canShare}<button onclick={share}>Share</button>{/if}
		<button onclick={download}>Download</button>
		<button onclick={clear}>Clear</button>
	</div>
	{#if status}<p role="status" class="ok">{status}</p>{/if}

	<p class="secondary">{entries.length} entries, newest first.</p>
	<ol class="log" data-testid="debug-log">
		{#each [...entries].reverse() as e, i (entries.length - i)}
			<li class={e.level}>
				<span class="meta">{time(e.t)} · {e.area}</span>
				<span class="msg">{e.message}</span>
			</li>
		{/each}
	</ol>
</div>

<style>
	.page {
		max-width: 480px;
		margin: 0 auto;
		padding: 16px 20px calc(var(--tabbar-height) + 24px + env(safe-area-inset-bottom));
	}
	.back {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		color: var(--text-secondary);
		text-decoration: none;
	}
	.secondary {
		color: var(--text-secondary);
	}
	.actions button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0 18px;
		min-height: 44px;
		margin: 4px 8px 4px 0;
		border-radius: 12px;
		background: var(--soft);
		color: var(--text);
		cursor: pointer;
	}
	.actions button.primary {
		background: var(--primary);
		color: var(--primary-text);
	}
	.ok {
		background: var(--soft);
		padding: 12px 16px;
		border-radius: 12px;
	}
	.log {
		list-style: none;
		padding: 0;
		margin: 0;
		font-family: ui-monospace, Menlo, monospace;
		font-size: 12px;
	}
	.log li {
		padding: 8px 0;
		border-bottom: 1px solid var(--divider);
		display: flex;
		flex-direction: column;
		gap: 2px;
		word-break: break-word;
	}
	.meta {
		color: var(--text-secondary);
	}
	.warn .msg {
		color: #a15c00;
	}
	.error .msg {
		color: var(--danger);
	}
</style>
