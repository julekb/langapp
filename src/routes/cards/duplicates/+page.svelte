<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { getAiProvider, isAiError } from '#lib/ai/index.js';
	import { findDuplicates } from '#lib/cards/find-duplicates.js';
	import {
		bestProgress,
		mergeDuplicates,
		setNotDuplicates,
		undoMerge,
		withoutDismissed,
		type MergeUndo
	} from '#lib/cards/merge-duplicates.js';
	import { countCards, formatDue } from '#lib/cards/service.js';
	import Notice from '#lib/components/ui/Notice.svelte';
	import { getRepos, openMainDb, type Card, type CardState } from '#lib/db/index.js';
	import { readSettings } from '#lib/settings/index.js';

	interface Item {
		card: Card;
		state: CardState | null;
	}
	interface Group {
		items: Item[];
		reason: string;
		keepId: string;
		/** The user said these are not duplicates. */
		dismissed: boolean;
	}

	let step = $state<'start' | 'searching' | 'results' | 'done'>('start');
	let total = $state<number | null>(null);
	let checked = $state(0);
	let groups = $state<Group[]>([]);
	/** Why Claude could not check everything. */
	let aiError = $state('');
	let needsKey = $state(false);
	let error = $state('');
	let saving = $state(false);
	let undo = $state<MergeUndo | null>(null);
	const leaving = new AbortController();

	const chosen = $derived(groups.filter((g) => !g.dismissed));
	const removeCount = $derived(chosen.reduce((n, g) => n + g.items.length - 1, 0));

	const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
	const cardsText = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`;

	onMount(() => {
		countCards().then(
			(n) => (total = n),
			(e) => (error = message(e))
		);
		return () => leaving.abort();
	});

	/** The card to keep when Claude has no suggestion: the best known one, else the oldest. */
	function defaultKeep(items: Item[]): string {
		const best = bestProgress(items.map((i) => i.state).filter((s) => s !== null));
		return (
			best?.card_id ??
			items.reduce((a, b) => (b.card.created_at < a.card.created_at ? b : a)).card.id
		);
	}

	async function search() {
		if (step === 'searching') return;
		step = 'searching';
		checked = 0;
		error = aiError = '';
		needsKey = false;
		try {
			const repos = await getRepos();
			const [settings, cards, states] = await Promise.all([
				readSettings(repos),
				repos.cards.list(),
				repos.cardState.listAll()
			]);
			total = cards.length;
			const result = await findDuplicates(cards, {
				getAi: () => getAiProvider(repos),
				nativeLanguage: settings.nativeLanguage,
				onProgress: (n) => (checked = n),
				signal: leaving.signal
			});
			const cardById = new Map(cards.map((c) => [c.id, c]));
			const stateById = new Map(
				states.filter((s) => s.side === 'front').map((s) => [s.card_id, s])
			);
			groups = (await withoutDismissed(repos, result.groups)).map((g) => {
				const items = g.ids.map((id) => ({
					card: cardById.get(id)!,
					state: stateById.get(id) ?? null
				}));
				return {
					items,
					reason: g.reason,
					keepId: g.keep ?? defaultKeep(items),
					dismissed: false
				};
			});
			if (result.error) {
				aiError = message(result.error);
				needsKey = isAiError(result.error) && ['no-key', 'invalid-key'].includes(result.error.code);
			}
			step = 'results';
		} catch (e) {
			error = message(e);
			step = 'start';
		}
	}

	async function dismiss(group: Group, dismissed: boolean) {
		error = '';
		try {
			await setNotDuplicates(
				await openMainDb(),
				group.items.map((i) => i.card.id),
				dismissed
			);
			group.dismissed = dismissed;
		} catch (e) {
			error = message(e);
		}
	}

	async function remove() {
		if (saving) return;
		saving = true;
		error = '';
		try {
			undo = await mergeDuplicates(
				await openMainDb(),
				chosen.map((g) => ({
					keepId: g.keepId,
					removeIds: g.items.map((i) => i.card.id).filter((id) => id !== g.keepId)
				}))
			);
			step = 'done';
		} catch (e) {
			error = message(e);
		} finally {
			saving = false;
		}
	}

	async function undoRemove() {
		if (!undo || saving) return;
		saving = true;
		error = '';
		try {
			await undoMerge(await openMainDb(), undo);
			undo = null;
			step = 'results';
		} catch (e) {
			error = message(e);
		} finally {
			saving = false;
		}
	}

	function progressText({ state }: Item): string {
		if (!state || state.state === 0) return 'Not reviewed yet';
		const due = formatDue({ due: state.due, isNew: false });
		return `${state.reps} ${state.reps === 1 ? 'review' : 'reviews'} · next: ${due.toLowerCase()}`;
	}
</script>

<div class="page">
	<a class="back" href={resolve('/cards')}>Cards</a>
	<h1 class="large-title">Find duplicates</h1>

	{#if error}<Notice kind="error">{error}</Notice>{/if}

	{#if step === 'start' || step === 'searching'}
		<p class="secondary">
			Claude looks for cards that teach the same word twice, like “casa” and “la casa”. You choose
			what to remove.
		</p>
		{#if total !== null && total < 2}
			<p>You need at least two cards.</p>
		{:else}
			<button
				type="button"
				class="primary full"
				disabled={total === null || step === 'searching'}
				onclick={search}
			>
				{step === 'searching' ? 'Checking…' : total ? `Check ${cardsText(total)}` : 'Check cards'}
			</button>
			{#if step === 'searching'}
				<p class="secondary" role="status">
					{checked ? `Checked ${checked} of ${total}.` : 'This can take a minute.'}
				</p>
			{/if}
		{/if}
	{:else if step === 'results'}
		{#if aiError}
			<Notice kind="error">
				Claude could not check all cards: {aiError}.
				{groups.length ? 'These are the matches found without it.' : ''}
				{#if needsKey}<a href={resolve('/settings')}>Open Settings</a>{/if}
			</Notice>
		{/if}

		{#if groups.length === 0}
			<p>{aiError ? 'No cards have the same front.' : 'No duplicates found.'}</p>
		{:else}
			<p class="secondary">
				Pick the card to keep in each group. It gets the best review progress and all tags of the
				group.
			</p>
			{#each groups as group, g (group.items[0].card.id)}
				<fieldset class:dismissed={group.dismissed}>
					<legend>{group.reason || 'Same word'}</legend>
					{#each group.items as item (item.card.id)}
						{@const kept = group.dismissed || group.keepId === item.card.id}
						<label class:kept>
							<input
								type="radio"
								name="keep-{g}"
								value={item.card.id}
								disabled={group.dismissed || saving}
								bind:group={group.keepId}
							/>
							<span class="text">
								<span class="front" lang="es">{item.card.front}</span>
								<span>{item.card.back}</span>
								<span class="secondary small">{progressText(item)}</span>
							</span>
							<span class="mark">{kept ? 'Keep' : 'Remove'}</span>
						</label>
					{/each}
					<button
						type="button"
						class="link"
						disabled={saving}
						onclick={() => dismiss(group, !group.dismissed)}
					>
						{group.dismissed ? 'Undo: these are duplicates' : 'Not duplicates, keep all'}
					</button>
				</fieldset>
			{/each}
		{/if}

		{#if removeCount}
			<div class="bar">
				<button type="button" class="primary full" disabled={saving} onclick={remove}>
					{saving ? 'Removing…' : `Remove ${cardsText(removeCount)}`}
				</button>
			</div>
		{:else}
			<button type="button" class="full" onclick={search}>Check again</button>
		{/if}
	{:else}
		<p role="status">Removed {cardsText(undo?.removedIds.length ?? 0)}.</p>
		<a class="done" href={resolve('/cards')}>Done</a>
		<button type="button" class="full" disabled={saving} onclick={undoRemove}>Undo</button>
	{/if}
</div>

<style>
	.back {
		color: var(--text-secondary);
		text-decoration: none;
	}
	.full {
		width: 100%;
		margin-top: 12px;
		font-size: 17px;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	fieldset {
		margin: 0 0 16px;
		padding: 0;
		border: 1px solid var(--divider);
		border-radius: 12px;
		min-width: 0;
	}
	legend {
		margin-left: 12px;
		padding: 0 4px;
		font-size: 14px;
		color: var(--text-secondary);
		overflow-wrap: anywhere;
	}
	label {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding: 10px 12px;
		border-bottom: 1px solid var(--divider);
		cursor: pointer;
	}
	.dismissed label {
		cursor: default;
	}
	input {
		flex: none;
		width: 22px;
		height: 22px;
		margin: 0;
		accent-color: var(--primary);
	}
	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		overflow-wrap: anywhere;
	}
	.front {
		font-weight: 600;
	}
	.small {
		font-size: 14px;
	}
	.mark {
		flex: none;
		font-size: 14px;
		color: var(--danger);
	}
	.kept .mark {
		color: var(--success);
	}
	.link {
		width: 100%;
		background: none;
		font-size: 15px;
		color: var(--text-secondary);
	}
	.bar {
		position: sticky;
		bottom: calc(var(--tabbar-height) + env(safe-area-inset-bottom));
		padding: 0 0 12px;
		background: var(--bg);
	}
	.done {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 50px;
		border-radius: 12px;
		background: var(--primary);
		color: var(--primary-text);
		font-weight: 600;
		text-decoration: none;
	}
</style>
