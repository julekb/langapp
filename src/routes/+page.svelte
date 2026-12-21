<script lang="ts">
	import { resolve } from '$app/paths';
	import { createRepos, openMainDb } from '#lib/db/index.js';
	import { todayQueue } from '#lib/review/session.js';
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
	import { latestOpenConversation, type OpenConversation } from '#lib/talk/store.js';
	import {
		conversationSub,
		languageLabel,
		summarizeQueue,
		writingSub
	} from '#lib/today/summary.js';
	import { loadVocabStats, type VocabStats } from '#lib/today/vocab.js';
	import WordsCard from '#lib/components/WordsCard.svelte';
	import {
		noteBlock,
		talkTopicQuery,
		writeTopicQuery,
		type NoteBlock,
		type NoteBlockTopic
	} from '#lib/today/notes-block.js';
	import { readFeedback, type Correction } from '#lib/writing/prompts.js';
	import Chip from '#lib/components/ui/Chip.svelte';
	import Notice from '#lib/components/ui/Notice.svelte';
	import Row from '#lib/components/ui/Row.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';

	let loading = $state(true);
	let error = $state('');
	let settings = $state<AppSettings | null>(null);
	let queueCount = $state(0);
	let openConversation = $state<OpenConversation | null>(null);
	let lastWriting = $state<Correction | null>(null);
	/** The topic whose sheet is open. */
	let picked = $state<NoteBlockTopic | null>(null);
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
	const chatHref = $derived(
		openConversation
			? `${resolve('/talk/chat')}?id=${encodeURIComponent(openConversation.id)}`
			: null
	);

	async function load() {
		try {
			const db = await openMainDb();
			const now = Date.now();
			const repos = createRepos(db);
			settings = await readSettings(repos);
			queueCount = (await todayQueue(db, now)).length;
			openConversation = await latestOpenConversation();
			const [attempt] = await repos.writingAttempts.list(1);
			lastWriting = attempt ? readFeedback(attempt.feedback) : null;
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
		<h1 class="large-title">Today</h1>
		{#if settings}
			<a class="study" href={resolve('/settings')}>
				{languageLabel(settings.language, settings.level)}
				<span aria-hidden="true">›</span>
			</a>
		{/if}
	</header>

	{#if warning}
		<Notice role="alert" data-testid="storage-warning">
			{warning.text}
			{#if warning.kind !== 'memory'}<a href={resolve('/settings')}>Settings</a>{/if}
		</Notice>
	{/if}
	{#if nudge}
		<Notice data-testid="home-screen-nudge">
			<p class="nudge-text">
				Add Langapp to your Home Screen so Safari keeps your data: tap Share, then Add to Home
				Screen.
			</p>
			<button type="button" class="nudge-button" onclick={dismissNudge}>Not now</button>
		</Notice>
	{/if}

	{#if loading}
		<p class="secondary">Loading…</p>
	{:else if error}
		<Notice kind="error">Could not load today: {error}</Notice>
	{:else}
		<section class="next" aria-labelledby="next-title" data-testid="next-up">
			<p class="next-line">Next up</p>
			{#if !summary.done}
				<h2 id="next-title">
					{summary.count}
					{summary.count === 1 ? 'card' : 'cards'} to review
				</h2>
				<p class="next-line">About {summary.minutes} min</p>
				<a class="action" href={resolve('/review')}>Start review</a>
			{:else if vocab && vocab.total === 0}
				<h2 id="next-title">Add your first words</h2>
				<a class="action" href={resolve('/notes/import')}>Import notes</a>
				<a class="action outline" href={resolve('/cards/edit')}>Add a card</a>
			{:else}
				<h2 id="next-title">Reviews done</h2>
				{#if chatHref}
					<p class="next-line">{conversationSub(openConversation)}</p>
					<a class="action" href={chatHref}>Continue conversation</a>
				{:else}
					<p class="next-line">Write a short exercise</p>
					<a class="action" href={resolve('/write')}>Start writing</a>
				{/if}
			{/if}
		</section>

		<h2 class="section-title">Then</h2>
		<Row
			title="Writing"
			sub={writingSub(lastWriting)}
			href={resolve('/write')}
			data-testid="writing-row"
		/>
		<Row
			title="Conversation"
			sub={conversationSub(openConversation)}
			href={chatHref ?? resolve('/talk')}
			data-testid="conversation-row"
		/>
		<Row
			title="Check-in"
			sub="Five quick questions"
			href={resolve('/talk') + '?kind=checkin'}
			data-testid="checkin-row"
		/>

		{#if vocab && vocab.total > 0}
			<h2 class="section-title">Your words</h2>
			<WordsCard stats={vocab} />
		{/if}

		{#if notes?.topics.length}
			<h2 class="section-title">From your last class</h2>
			<div class="chips" data-testid="note-topics">
				{#each notes.topics as topic (topic.id)}
					<Chip
						class="topic-chip"
						aria-haspopup="dialog"
						data-testid="note-topic"
						onclick={() => (picked = topic)}
					>
						{topic.name}
					</Chip>
				{/each}
			</div>
		{/if}

		<div class="sync-slot" data-slot="sync">
			{#if syncText(syncStatus)}
				<p class="sync-line" role="status" data-testid="sync-status">{syncText(syncStatus)}</p>
			{/if}
		</div>
	{/if}
</div>

<Sheet open={picked !== null} title={picked?.name ?? ''} onclose={() => (picked = null)}>
	{#if picked}
		<Row
			title="Write about it"
			sub="A short exercise"
			href={resolve('/write') + writeTopicQuery(picked.id)}
		/>
		<Row
			title="Talk about it"
			sub="With the tutor"
			href={resolve('/talk') + talkTopicQuery(picked.id)}
		/>
	{/if}
</Sheet>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		column-gap: 12px;
		margin-bottom: 12px;
	}
	.top h1 {
		margin: 0;
	}
	.study {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-height: 44px;
		margin-left: auto;
		color: var(--text-secondary);
		font-size: 15px;
		text-decoration: none;
	}
	.nudge-text {
		margin: 0 0 8px;
	}
	.nudge-button {
		padding: 0 16px;
		background: var(--bg);
	}
	.next {
		display: flex;
		flex-direction: column;
		padding: 18px;
		border-radius: 18px;
		background: var(--primary);
		color: var(--primary-text);
		overflow-wrap: anywhere;
	}
	.next h2 {
		margin: 0;
		font-size: 26px;
		line-height: 1.2;
	}
	.next-line {
		margin: 0;
		font-size: 15px;
	}
	.action {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 50px;
		margin-top: 14px;
		padding: 8px 12px;
		border: 1px solid var(--primary-text);
		border-radius: 12px;
		background: var(--primary-text);
		color: var(--primary);
		font-weight: 600;
		text-align: center;
		text-decoration: none;
	}
	.action.outline {
		margin-top: 8px;
		background: none;
		color: var(--primary-text);
	}
	.chips :global(.topic-chip) {
		max-width: 100%;
		overflow-wrap: anywhere;
	}
	.section-title + .chips {
		margin-top: 8px;
	}
	.sync-line {
		margin: 16px 0 0;
		font-size: 13px;
		text-align: center;
		color: var(--text-secondary);
	}
</style>
