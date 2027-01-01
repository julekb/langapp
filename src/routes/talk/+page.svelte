<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Icon from '#lib/components/ui/Icon.svelte';
	import Notice from '#lib/components/ui/Notice.svelte';
	import Row from '#lib/components/ui/Row.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import { getRepos, openMainDb, type Topic } from '#lib/db/index.js';
	import { listNoteRows, type NoteRow } from '#lib/notes/index.js';
	import { todayQueue } from '#lib/review/session.js';
	import { startOfLocalDay } from '#lib/srs/index.js';
	import {
		MAX_WORDS,
		NOTE_REF_PREFIX,
		describeTalkError,
		latestOpenConversation,
		startConversation,
		type OpenConversation,
		type TalkErrorInfo,
		type TopicChoice
	} from '#lib/talk/index.js';

	let topics = $state<Topic[]>([]);
	/** Newest first, so the first one is the last class. */
	let notes = $state<NoteRow[]>([]);
	let dueCount = $state(0);
	let open = $state<OpenConversation | null>(null);
	let ready = $state(false);
	let custom = $state('');
	let field: HTMLInputElement | undefined = $state();
	let busy = $state(false);
	let error = $state<TalkErrorInfo | null>(null);
	let sheet = $state<'grammar' | 'class' | null>(null);

	/** `?topic=<id>` opens the grammar sheet with that topic first; `?kind=checkin` starts a check-in. */
	const requestedTopic = $derived(page.url.searchParams.get('topic'));
	const requestedKind = $derived(page.url.searchParams.get('kind'));
	let autoStarted = false;

	const sheetTopics = $derived(
		[...topics].sort((a, b) => Number(b.id === requestedTopic) - Number(a.id === requestedTopic))
	);

	const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
	const oldDateFormat = new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	});

	function when(time: number): string {
		const now = Date.now();
		// Rounded, because a day with a clock change is not 24 hours long.
		const days = Math.round((startOfLocalDay(now) - startOfLocalDay(time)) / 86_400_000);
		if (days <= 0) return 'Today';
		if (days === 1) return 'Yesterday';
		const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear();
		return (sameYear ? dateFormat : oldDateFormat).format(time);
	}

	/**
	 * `replace` swaps this history entry for the chat, so Back skips the auto-start address.
	 * Used when a link from Today opened this page; a button here keeps normal history.
	 */
	async function start(choice: TopicChoice, replace = false) {
		if (busy) return;
		busy = true;
		error = null;
		sheet = null;
		try {
			const conv = await startConversation(choice);
			await goto(`${resolve('/talk/chat')}?id=${encodeURIComponent(conv.id)}`, {
				replaceState: replace
			});
		} catch (e) {
			error = describeTalkError(e);
		} finally {
			busy = false;
		}
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (custom.trim()) start({ kind: 'custom', ref: custom });
		else field?.focus();
	}

	$effect(() => {
		(async () => {
			try {
				const repos = await getRepos();
				const [t, n, queue, last] = await Promise.all([
					repos.topics.list(),
					listNoteRows(),
					openMainDb().then((db) => todayQueue(db, Date.now())),
					latestOpenConversation()
				]);
				topics = t;
				notes = n;
				dueCount = new Set(queue.map((i) => i.card.id)).size;
				open = last;
				ready = true;
				if (t.some((x) => x.id === requestedTopic)) sheet = 'grammar';
			} catch (e) {
				error = describeTalkError(e);
			}
		})();
	});

	$effect(() => {
		if (requestedKind === 'checkin' && !autoStarted) {
			autoStarted = true;
			start({ kind: 'checkin' }, true);
		}
	});
</script>

<div class="page">
	<div class="head">
		<h1 class="large-title">Talk</h1>
		<a class="history" href={resolve('/talk/history')}>History</a>
	</div>

	{#if error}
		<Notice kind="error" data-testid="error">
			{error.message}
			{#if error.settings}<a href={resolve('/settings')}>Open Settings</a>{/if}
		</Notice>
	{/if}

	<form class="own" onsubmit={submit}>
		<input
			class="input"
			bind:this={field}
			bind:value={custom}
			aria-label="What do you want to talk about?"
			placeholder="What do you want to talk about?"
			autocomplete="off"
			enterkeyhint="go"
		/>
		<button type="submit" class="go" aria-label="Start" disabled={busy}>
			<Icon name="send" />
		</button>
	</form>

	{#if open}
		<section data-testid="continue">
			<h2 class="section-title">Continue</h2>
			<Row
				title={open.title || 'Conversation'}
				sub="{when(open.lastMessageAt)} · {open.messageCount} {open.messageCount === 1
					? 'message'
					: 'messages'}"
				href={`${resolve('/talk/chat')}?id=${encodeURIComponent(open.id)}`}
			/>
		</section>
	{/if}

	{#if ready}
		<section data-testid="ideas">
			<h2 class="section-title">Ideas for today</h2>
			<Row
				title="Use your due words"
				sub={dueCount === 0
					? 'No words are due'
					: dueCount === 1
						? '1 word, the tutor works it in'
						: dueCount > MAX_WORDS
							? `${dueCount} words, the tutor works in the first ${MAX_WORDS}`
							: `${dueCount} words, the tutor works them in`}
				disabled={busy || dueCount === 0}
				onclick={() => start({ kind: 'vocab' })}
			/>
			{#if notes.length}
				<Row
					title="Your last class"
					sub={notes[0].note.title}
					disabled={busy}
					onclick={() => start({ kind: 'last_class' })}
				/>
			{:else}
				<Row
					title="Your last class"
					sub="Import your class notes first"
					href={resolve('/notes/import')}
				/>
			{/if}
			{#if topics.length}
				<Row
					title="Practice grammar"
					sub={topics
						.slice(0, 3)
						.map((t) => t.name)
						.join(', ')}
					disabled={busy}
					onclick={() => (sheet = 'grammar')}
				/>
			{:else}
				<Row
					title="Practice grammar"
					sub="Import class notes to get topics"
					href={resolve('/notes/import')}
				/>
			{/if}
			{#if notes.length}
				<Row
					title="Words from a class"
					sub="The vocabulary of one class"
					disabled={busy}
					onclick={() => (sheet = 'class')}
				/>
			{:else}
				<Row
					title="Words from a class"
					sub="Import your class notes first"
					href={resolve('/notes/import')}
				/>
			{/if}
			<Row
				title="Check-in"
				sub="Five questions, then what to do next"
				disabled={busy}
				onclick={() => start({ kind: 'checkin' })}
			/>
		</section>
	{/if}
</div>

<Sheet
	open={sheet !== null}
	title={sheet === 'class' ? 'Which class?' : 'Which topic?'}
	onclose={() => (sheet = null)}
>
	{#if sheet === 'class'}
		{#each notes as { note } (note.id)}
			<Row
				title={note.title}
				onclick={() => start({ kind: 'vocab', ref: NOTE_REF_PREFIX + note.id })}
			/>
		{/each}
	{:else}
		{#each sheetTopics as t (t.id)}
			<Row
				title={t.name}
				onclick={() => start({ kind: 'grammar', ref: t.id }, requestedTopic !== null)}
			/>
		{/each}
	{/if}
</Sheet>

<style>
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 8px;
	}
	.head h1 {
		margin: 0;
	}
	.history {
		display: flex;
		align-items: center;
		min-height: 44px;
		text-decoration: none;
	}
	.own {
		display: flex;
		gap: 8px;
		margin-top: 12px;
	}
	.own .input {
		flex: 1;
		min-width: 0;
		text-overflow: ellipsis;
	}
	.go {
		flex: none;
		display: grid;
		place-items: center;
		width: 46px;
		height: 46px;
		padding: 0;
		border-radius: 50%;
		background: var(--primary);
		color: var(--primary-text);
	}
	.go:disabled {
		opacity: 0.5;
	}
</style>
