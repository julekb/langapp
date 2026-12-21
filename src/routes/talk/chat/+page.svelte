<script lang="ts">
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import ConversationSummary from '#lib/components/talk/ConversationSummary.svelte';
	import {
		describeTalkError,
		finishAndSummarize,
		getConversation,
		readSummary,
		type ConversationSummary as Summary,
		sendUserMessage,
		streamReply,
		type TalkErrorInfo
	} from '#lib/talk/index.js';
	import VoiceControls from '#lib/components/talk/VoiceControls.svelte';

	interface Bubble {
		id: string;
		role: 'user' | 'assistant';
		content: string;
	}

	const id = $derived(page.url.searchParams.get('id'));
	let title = $state('');
	let bubbles = $state<Bubble[]>([]);
	let streaming = $state('');
	let busy = $state(false);
	let loaded = $state(false);
	let missing = $state(false);
	let input = $state('');
	let error = $state<TalkErrorInfo | null>(null);
	let controller: AbortController | null = null;
	let log: HTMLElement | undefined = $state();
	let loadedId: string | null = null;
	let heardByVoice = false;
	let lastReply = $state<{ id: string; text: string } | null>(null);
	let voice: { silence(): void } | undefined = $state();
	let summary = $state<Summary | null>(null);
	let finishing = $state(false);
	let finishFailed = false;

	async function scrollDown() {
		await tick();
		log?.scrollTo({ top: log.scrollHeight });
	}

	async function load(convId: string) {
		const conv = await getConversation(convId);
		if (!conv) {
			missing = true;
			loaded = true;
			return;
		}
		title = conv.title;
		summary = readSummary(conv.summary);
		bubbles = conv.messages.map((m) => ({ id: m.id, role: m.role, content: m.content }));
		loaded = true;
		await scrollDown();
		// A new conversation has no messages yet: the tutor opens it.
		if (bubbles.length === 0) await reply(convId);
	}

	$effect(() => {
		const convId = id;
		if (!convId || convId === loadedId) {
			if (!convId) loaded = true;
			return;
		}
		loadedId = convId;
		load(convId).catch((e) => {
			error = describeTalkError(e);
			loaded = true;
		});
	});

	async function reply(convId: string): Promise<string> {
		let text = '';
		busy = true;
		streaming = '';
		finishFailed = false;
		error = null;
		controller = new AbortController();
		try {
			const saved = await streamReply(
				convId,
				(text) => {
					streaming = text;
					scrollDown();
				},
				controller.signal
			);
			if (saved) {
				bubbles.push({ id: saved.id, role: 'assistant', content: saved.content });
				text = saved.content;
				lastReply = { id: saved.id, text };
			}
		} catch (e) {
			error = describeTalkError(e);
			// A partial reply that failed midway is saved by the service; show it.
			const conv = await getConversation(convId).catch(() => null);
			if (conv)
				bubbles = conv.messages.map((m) => ({ id: m.id, role: m.role, content: m.content }));
		} finally {
			streaming = '';
			busy = false;
			controller = null;
			scrollDown();
		}
		return text;
	}

	/** One hands-free turn: send the heard text, stream the reply, return its text. */
	async function respondByVoice(text: string): Promise<string> {
		if (!id) throw new Error('Conversation not found');
		error = null;
		const m = await sendUserMessage(id, text, 'voice');
		bubbles.push({ id: m.id, role: 'user', content: m.content });
		await scrollDown();
		const reply_ = await reply(id);
		if (error) throw new Error((error as TalkErrorInfo).message);
		return reply_;
	}

	async function send() {
		const text = input.trim();
		if (!text || busy || !id) return;
		const via = heardByVoice ? 'voice' : 'text';
		input = '';
		heardByVoice = false;
		error = null;
		try {
			const m = await sendUserMessage(id, text, via);
			bubbles.push({ id: m.id, role: 'user', content: m.content });
			await scrollDown();
			await reply(id);
		} catch (e) {
			error = describeTalkError(e);
		}
	}

	/** Retries the tutor's reply after an error (the last message is the learner's, or none). */
	function retry() {
		if (finishFailed) finish();
		else if (id && !busy) reply(id);
	}

	async function finish() {
		if (!id || busy || finishing) return;
		finishing = true;
		finishFailed = false;
		error = null;
		try {
			summary = await finishAndSummarize(id);
		} catch (e) {
			finishFailed = true;
			error = describeTalkError(e);
		} finally {
			finishing = false;
		}
	}

	function stop() {
		controller?.abort();
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	}
</script>

<div class="chat">
	<header>
		<a class="back" href={resolve('/talk')} aria-label="Back to Talk">Back</a>
		<h1>{title || 'Conversation'}</h1>
		<a class="link" href={resolve('/talk/history')}>History</a>
	</header>

	{#if missing || (!id && loaded)}
		<p class="secondary pad">Conversation not found.</p>
	{:else}
		<div class="log" bind:this={log} data-testid="log" aria-live="polite">
			{#each bubbles as b (b.id)}
				<p class="bubble {b.role}" data-role={b.role}>{b.content}</p>
			{/each}
			{#if busy}
				<p class="bubble assistant" data-role="assistant" data-testid="streaming">
					{streaming || '...'}
				</p>
			{/if}
		</div>

		{#if error}
			<p class="error" role="alert" data-testid="error">
				{error.message}
				{#if error.settings}<a href={resolve('/settings')}>Open Settings</a>{/if}
				{#if !error.settings && !busy && !finishing}<button
						type="button"
						class="retry"
						onclick={retry}
					>
						Try again
					</button>{/if}
			</p>
		{/if}

		{#if summary}
			<ConversationSummary {summary} {title} />
		{:else}
			<VoiceControls
				bind:this={voice}
				reply={lastReply}
				{busy}
				onHeard={(t) => {
					heardByVoice = true;
					input = input.trim() ? `${input.trim()} ${t}` : t;
				}}
				respond={respondByVoice}
			/>

			<form
				class="composer"
				onsubmit={(e) => {
					e.preventDefault();
					send();
				}}
			>
				<textarea
					rows="1"
					bind:value={input}
					onkeydown={onKey}
					oninput={() => voice?.silence()}
					aria-label="Your message"
					placeholder="Write in Spanish"
					data-testid="message"></textarea>
				{#if busy}
					<button type="button" onclick={stop} data-testid="stop">Stop</button>
				{:else}
					<button type="submit" class="primary" disabled={!input.trim()} data-testid="send">
						Send
					</button>
				{/if}
				<button
					type="button"
					onclick={finish}
					disabled={busy || finishing || bubbles.length === 0}
					data-testid="finish"
				>
					{finishing ? 'Finishing...' : 'Finish'}
				</button>
			</form>
		{/if}
	{/if}
</div>

<style>
	.chat {
		display: flex;
		flex-direction: column;
		height: calc(100dvh - var(--tabbar-height) - env(safe-area-inset-bottom));
		max-width: 640px;
		margin: 0 auto;
		padding: 12px 16px 0;
		box-sizing: border-box;
	}
	header {
		display: flex;
		align-items: baseline;
		gap: 12px;
		padding-bottom: 8px;
	}
	h1 {
		flex: 1;
		font-size: 17px;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-align: center;
	}
	.back,
	.link {
		font-weight: 600;
	}
	.log {
		flex: 1;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 0;
	}
	.bubble {
		margin: 0;
		padding: 10px 14px;
		border-radius: 18px;
		max-width: 85%;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.bubble.assistant {
		align-self: flex-start;
		background: var(--soft);
	}
	.bubble.user {
		align-self: flex-end;
		background: var(--primary);
		color: var(--primary-text);
	}
	.composer {
		display: flex;
		gap: 8px;
		align-items: flex-end;
		padding: 8px 0 12px;
	}
	textarea {
		flex: 1;
		font: inherit;
		border-radius: 12px;
		border: 0;
		background: var(--soft);
		padding: 10px 12px;
		color: var(--text);
		min-height: 44px;
		max-height: 120px;
		resize: none;
	}
	button:disabled {
		opacity: 0.5;
	}
	.error {
		color: var(--danger);
		margin: 4px 0;
	}
	.pad {
		padding: 16px 0;
	}
</style>
