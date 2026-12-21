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
		splitReply,
		streamReply,
		type Correction,
		type TalkErrorInfo
	} from '#lib/talk/index.js';
	import VoiceControls from '#lib/components/talk/VoiceControls.svelte';
	import Icon, { type IconName } from '#lib/components/ui/Icon.svelte';
	import Notice from '#lib/components/ui/Notice.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';

	interface Bubble {
		id: string;
		role: 'user' | 'assistant';
		/** As stored: a tutor reply can start with correction marks. Show it through `lines`. */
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
	let voice: { silence(): void; mic(): void } | undefined = $state();
	let canListen = $state(false);
	let micListening = $state(false);
	/** True from Send until the reply starts, so the button cannot turn into a mic in between. */
	let sending = $state(false);
	let logHeight = $state(0);
	let summary = $state<Summary | null>(null);
	let finishing = $state(false);
	let finishFailed = false;
	let summaryOpen = $state(false);

	/** The chat as shown: tutor replies without marks, their corrections under the learner's message. */
	const lines = $derived(
		bubbles.map((b, i) =>
			b.role === 'user'
				? { id: b.id, role: b.role, text: b.content, corrections: [] }
				: { id: b.id, role: b.role, ...repliesTo(splitReply(b.content), bubbles[i - 1]) }
		)
	);
	const live = $derived(repliesTo(splitReply(streaming, true), bubbles.at(-1)));

	/** Corrections belong to a learner's message; without one before the reply there are none. */
	function repliesTo(split: ReturnType<typeof splitReply>, before: Bubble | undefined) {
		return before?.role === 'user' ? split : { ...split, corrections: [] };
	}

	/** What the one round button does now. */
	const action = $derived.by((): { id: string; label: string; icon: IconName } => {
		if (micListening) return { id: 'mic-stop', label: 'Stop listening', icon: 'stop' };
		if (busy || sending) return { id: 'stop', label: 'Stop', icon: 'stop' };
		if (canListen && !input.trim()) return { id: 'mic', label: 'Mic', icon: 'mic' };
		return { id: 'send', label: 'Send', icon: 'send' };
	});
	const actionOff = $derived(
		!loaded || finishing || (sending && !busy) || (action.id === 'send' && !input.trim())
	);

	/** Runs inside the tap: `mic()` must start listening before any await, or iPhone hears nothing. */
	function act() {
		if (action.id === 'mic' || action.id === 'mic-stop') voice?.mic();
		else if (action.id === 'stop') stop();
		else send();
	}

	// Keep the newest message in view when the bar below grows or shrinks.
	$effect(() => {
		if (logHeight) void scrollDown();
	});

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
		summaryOpen = summary !== null;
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
				text = splitReply(saved.content).text;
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
		if (!text || busy || sending || finishing || !id) return;
		const via = heardByVoice ? 'voice' : 'text';
		input = '';
		heardByVoice = false;
		error = null;
		sending = true;
		try {
			const m = await sendUserMessage(id, text, via);
			bubbles.push({ id: m.id, role: 'user', content: m.content });
			await scrollDown();
			await reply(id);
		} catch (e) {
			error = describeTalkError(e);
		} finally {
			sending = false;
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
			summaryOpen = true;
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
		<a class="back" href={resolve('/talk')} aria-label="Back to Talk"><Icon name="back" /></a>
		<h1>{title || 'Conversation'}</h1>
		{#if id && !missing && !summary}
			<button
				type="button"
				class="finish"
				onclick={finish}
				disabled={busy || sending || finishing || bubbles.length === 0}
				data-testid="finish"
			>
				{finishing ? 'Finishing…' : 'Finish'}
			</button>
		{/if}
	</header>

	{#if missing || (!id && loaded)}
		<p class="secondary pad">Conversation not found.</p>
	{:else}
		<div
			class="log"
			bind:this={log}
			bind:clientHeight={logHeight}
			data-testid="log"
			aria-live="polite"
		>
			{#each lines as line (line.id)}
				{@render corrected(line.corrections)}
				{#if line.text}
					<p class="bubble {line.role}" data-role={line.role}>{line.text}</p>
				{/if}
			{/each}
			{#if busy}
				{@render corrected(live.corrections)}
				<p class="bubble assistant" data-role="assistant" data-testid="streaming">
					{live.text || '...'}
				</p>
			{/if}
		</div>

		{#if error}
			<div class="problem">
				<Notice kind="error" data-testid="error">
					{error.message}
					{#if error.settings}
						<a href={resolve('/settings')}>Open Settings</a>
					{:else if !busy && !finishing}
						<button type="button" class="retry" onclick={retry}>Try again</button>
					{/if}
				</Notice>
			</div>
		{/if}

		{#if summary}
			<div class="finished">
				<button type="button" onclick={() => (summaryOpen = true)}>Show summary</button>
			</div>
			<Sheet bind:open={summaryOpen} title="Well done">
				<ConversationSummary {summary} {title} />
			</Sheet>
		{:else}
			<VoiceControls
				bind:this={voice}
				bind:canListen
				bind:micListening
				reply={lastReply}
				busy={busy || sending || finishing}
				onHeard={(t) => {
					heardByVoice = true;
					input = input.trim() ? `${input.trim()} ${t}` : t;
				}}
				respond={respondByVoice}
			>
				<div class="composer">
					<textarea
						class="input"
						rows="1"
						bind:value={input}
						onkeydown={onKey}
						oninput={() => voice?.silence()}
						aria-label="Your message"
						placeholder={canListen ? 'Write or speak in Spanish' : 'Write in Spanish'}
						data-testid="message"></textarea>
					<!-- Not a submit button: its action can change while a tap is being handled. -->
					<button
						type="button"
						class="round"
						onclick={act}
						disabled={actionOff}
						aria-label={action.label}
						data-testid={action.id}
					>
						<Icon name={action.icon} size={22} />
					</button>
				</div>
			</VoiceControls>
		{/if}
	{/if}
</div>

{#snippet corrected(list: Correction[])}
	{#each list as c, i (i)}
		<p class="correction" data-testid="correction"><del>{c.wrong}</del> <ins>{c.right}</ins></p>
	{/each}
{/snippet}

<style>
	.chat {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	header {
		display: grid;
		grid-template-columns: minmax(72px, auto) minmax(0, 1fr) minmax(72px, auto);
		align-items: center;
		gap: 8px;
		min-height: 65px;
		padding: 10px max(12px, calc((100% - 616px) / 2));
		border-bottom: 1px solid var(--divider);
	}
	h1 {
		font-size: 16px;
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-align: center;
	}
	.back {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
	}
	.finish {
		justify-self: end;
		padding: 0 6px;
		background: none;
		font-weight: 600;
	}
	.log {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 22px max(18px, calc((100% - 604px) / 2));
	}
	.bubble {
		margin: 0;
		padding: 9px 13px;
		border-radius: 18px;
		max-width: 86%;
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
	.correction {
		align-self: flex-end;
		max-width: 86%;
		margin: -2px 4px 2px;
		font-size: 14px;
		text-align: right;
		overflow-wrap: anywhere;
	}
	.composer {
		display: flex;
		gap: 8px;
		align-items: flex-end;
	}
	textarea {
		display: block;
		flex: 1;
		min-width: 0;
		max-height: 120px;
		resize: none;
		/* Grows with the text where the browser supports it. */
		field-sizing: content;
	}
	.round {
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
	button:disabled {
		opacity: 0.5;
	}
	.problem {
		padding: 0 max(14px, calc((100% - 612px) / 2));
	}
	.retry {
		padding: 0 6px;
		background: none;
		font-weight: 600;
		text-decoration: underline;
	}
	.finished {
		padding: 10px max(14px, calc((100% - 612px) / 2)) calc(10px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--divider);
	}
	.finished button {
		width: 100%;
	}
	.pad {
		padding: 16px 20px;
		margin: 0;
	}
</style>
