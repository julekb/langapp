<script lang="ts">
	import { resolve } from '$app/paths';
	import { createRepos, openMainDb } from '#lib/db/index.js';
	import { loadSession } from '#lib/review/session.js';
	import { readSettings, type AppSettings } from '#lib/settings/index.js';
	import { getSyncEngine, type SyncStatus } from '#lib/sync/index.js';
	import { isIOS } from '#lib/platform/index.js';
	import {
		installNudge,
		isStandalone,
		loadStorageFacts,
		shouldNudgeInstall,
		storageWarning,
		type StorageWarning
	} from '#lib/storage/index.js';
	import { conversationSub, languageLabel, summarizeQueue } from '#lib/today/summary.js';
	import { loadVocabStats, type VocabStats } from '#lib/today/vocab.js';
	import WordsCard from '#lib/components/WordsCard.svelte';
	import {
		noteBlock,
		talkTopicQuery,
		writeTopicQuery,
		type NoteBlock
	} from '#lib/today/notes-block.js';

	let loading = $state(true);
	let error = $state('');
	let settings = $state<AppSettings | null>(null);
	let queueCount = $state(0);
	let conversationCount = $state(0);
	let syncStatus = $state<SyncStatus>({ kind: 'idle' });
	let notes = $state<NoteBlock | null>(null);
	let warning = $state<StorageWarning | null>(null);
	let nudge = $state(false);
	let vocab = $state<VocabStats | null>(null);

	const refreshWarning = () =>
		loadStorageFacts().then(
			(f) => (warning = storageWarning(f)),
			() => {}
		);

	function dismissNudge() {
		installNudge.dismiss();
		nudge = false;
	}

	function syncText(s: SyncStatus): string {
		switch (s.kind) {
			case 'syncing':
				return 'Syncing';
			case 'synced':
				return `Synced ${new Date(s.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
			case 'offline':
				return 'Offline';
			case 'needs-reconnect':
				return 'Sync paused. Changes are saved on this device';
			case 'no-folder':
				return 'Drive folder not found. Try again in Settings';
			case 'error':
				return 'Sync failed';
			default:
				return '';
		}
	}

	const summary = $derived(summarizeQueue(queueCount));

	async function load() {
		try {
			const db = await openMainDb();
			const now = Date.now();
			settings = await readSettings(createRepos(db));
			queueCount = (await loadSession(db, now)).length;
			const repos = createRepos(db);
			conversationCount = (await repos.conversations.list()).length;
			const latest = await repos.notes.latest();
			vocab = await loadVocabStats(db, now);
			notes = noteBlock(latest, latest ? await repos.topics.listByNote(latest.id) : []);
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		load();
		nudge = shouldNudgeInstall({
			ios: isIOS(),
			standalone: isStandalone(),
			dismissedAt: installNudge.dismissedAt(),
			now: Date.now()
		});
		let unsubscribe: (() => void) | undefined;
		let last = '';
		getSyncEngine().then((e) => {
			unsubscribe = e.subscribe((s) => {
				syncStatus = s;
				// A finished sync may have brought new cards or reviews.
				if (s.kind === 'synced' && last === 'syncing') load();
				if (s.kind !== 'syncing') void refreshWarning();
				last = s.kind;
			});
		});
		return () => unsubscribe?.();
	});
</script>

<div class="page">
	<header class="top">
		{#if settings}
			<a class="study" href={resolve('/settings')}>
				{languageLabel(settings.language, settings.level)}
				<span class="chev" aria-hidden="true">›</span>
			</a>
		{/if}
	</header>

	<h1 class="large-title">Today</h1>

	{#if warning}
		<p class="notice" role="alert" data-testid="storage-warning">
			{warning.text}
			{#if warning.kind !== 'memory'}<a href={resolve('/settings')}>Settings</a>{/if}
		</p>
	{/if}
	{#if nudge}
		<div class="notice" data-testid="home-screen-nudge">
			<p>
				Add Langapp to your Home Screen so Safari keeps your data: tap Share, then Add to Home
				Screen.
			</p>
			<button type="button" onclick={dismissNudge}>Not now</button>
		</div>
	{/if}

	{#if loading}
		<p class="secondary">Loading…</p>
	{:else if error}
		<p role="alert">Could not load today: {error}</p>
	{:else}
		<h2 class="section">Your plan</h2>
		<ul class="rows">
			<li>
				<a
					class="row"
					href={resolve('/review')}
					aria-disabled={summary.done ? 'true' : undefined}
					tabindex={summary.done ? -1 : undefined}
					data-testid="flashcards-row"
					data-done={summary.done ? 'true' : 'false'}
				>
					<span class="row-icon" aria-hidden="true">
						<svg
							viewBox="0 0 24 24"
							width="24"
							height="24"
							fill="none"
							stroke="currentColor"
							stroke-width="1.5"
							stroke-linecap="round"
							stroke-linejoin="round"
						>
							<path d="M4 5h16v15H4zM4 10h16" />
						</svg>
					</span>
					<span class="row-text">
						<span class="row-title">Flashcards</span>
						<span class="row-sub secondary" data-testid="flashcards-sub">
							{#if summary.done}
								<s>Done</s>
							{:else}
								{summary.count}
								{summary.count === 1 ? 'card' : 'cards'} · about {summary.minutes} min
							{/if}
						</span>
					</span>
					{#if !summary.done}
						<span class="chev" aria-hidden="true">›</span>
					{/if}
				</a>
			</li>
			<li>
				<a class="row" href={resolve('/write')} data-testid="writing-row">
					<span class="row-text">
						<span class="row-title">Writing</span>
					</span>
					<span class="chev" aria-hidden="true">›</span>
				</a>
			</li>
			<li>
				<a class="row" href={resolve('/talk')} data-testid="conversation-row">
					<span class="row-text">
						<span class="row-title">Conversation</span>
						<span class="row-sub secondary" data-testid="conversation-sub">
							{conversationSub(conversationCount)}
						</span>
					</span>
					<span class="chev" aria-hidden="true">›</span>
				</a>
			</li>
			<li>
				<a class="row" href={resolve('/talk') + '?kind=checkin'} data-testid="checkin-row">
					<span class="row-text">
						<span class="row-title">Check-in</span>
						<span class="row-sub secondary">The tutor asks five questions</span>
					</span>
					<span class="chev" aria-hidden="true">›</span>
				</a>
			</li>
		</ul>

		{#if vocab && vocab.total > 0}
			<h2 class="section">Your words</h2>
			<WordsCard stats={vocab} />
		{/if}

		{#if notes}
			<h2 class="section">From your notes</h2>
			<p class="note-title" data-testid="note-title">{notes.title}</p>
			{#if notes.topics.length}
				<ul class="rows" data-testid="note-topics">
					{#each notes.topics as topic (topic.id)}
						<li class="topic-row" data-testid="note-topic">
							<span class="row-text">
								<span class="row-title">{topic.name}</span>
							</span>
							<a
								class="pill"
								href={resolve('/write') + writeTopicQuery(topic.id)}
								aria-label="Write about {topic.name}"
								data-testid="note-topic-write"
							>
								Write
							</a>
							<a
								class="pill"
								href={resolve('/talk') + talkTopicQuery(topic.id)}
								aria-label="Talk about {topic.name}"
								data-testid="note-topic-talk"
							>
								Talk
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}

		{#if !summary.done}
			<a class="continue" href={resolve('/review')}>Continue</a>
		{/if}

		<div class="sync-slot" data-slot="sync">
			{#if syncText(syncStatus)}
				<p class="sync-line" role="status" data-testid="sync-status">{syncText(syncStatus)}</p>
			{/if}
		</div>
	{/if}
</div>

<style>
	.notice {
		margin: 8px 0 12px;
		padding: 12px;
		border-radius: 12px;
		background: var(--soft);
	}
	.notice p {
		margin: 0 0 8px;
	}
	.notice button {
		min-height: 40px;
		padding: 0 16px;
		border-radius: 10px;
	}
	.top {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 4px;
	}
	.study {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		align-self: flex-start;
		min-height: 44px;
		color: var(--text-secondary);
		font-size: 15px;
		text-decoration: none;
	}
	.section {
		font-size: 13px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-secondary);
		margin: 28px 0 8px;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--divider);
	}
	.rows li {
		border-bottom: 1px solid var(--divider);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		min-height: 64px;
		padding: 8px 0;
		color: var(--text);
		text-decoration: none;
	}
	.row[aria-disabled='true'] {
		pointer-events: none;
	}
	.topic-row {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 64px;
		padding: 8px 0;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		padding: 0 14px;
		border: 1px solid var(--divider);
		border-radius: 999px;
		color: var(--primary);
		font-size: 15px;
		font-weight: 600;
		text-decoration: none;
	}
	.row-icon {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		flex: none;
	}
	.row-text {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.row-title {
		font-size: 17px;
		font-weight: 600;
	}
	.row-sub {
		font-size: 15px;
	}
	.note-title {
		margin: 0 0 8px;
		font-size: 17px;
		font-weight: 600;
	}
	.chev {
		color: var(--chevron);
		font-size: 22px;
		line-height: 1;
	}
	.continue {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		min-height: 56px;
		margin-top: 24px;
		border-radius: 12px;
		background: var(--primary);
		color: var(--primary-text);
		font-size: 17px;
		font-weight: 600;
		text-decoration: none;
	}
	.sync-slot {
		min-height: 0;
	}
	.sync-line {
		margin: 12px 0 0;
		font-size: 13px;
		text-align: center;
		color: var(--text-secondary);
	}
</style>
