<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { createCard, getCard, parseTags, updateCard } from '#lib/cards/service.js';

	const id = $derived(page.url.searchParams.get('id'));

	let front = $state('');
	let back = $state('');
	let partOfSpeech = $state('');
	let pronunciation = $state('');
	let example = $state('');
	let source = $state('');
	let tagText = $state('');
	let loading = $state(true);
	let notFound = $state(false);
	let saving = $state(false);
	let error = $state('');
	/** A new word that is already a card: ask before adding it again. */
	let duplicate = $state(false);

	$effect(() => {
		const cardId = id;
		loading = true;
		notFound = false;
		(async () => {
			if (cardId) {
				const card = await getCard(cardId);
				if (!card) {
					notFound = true;
				} else {
					front = card.front;
					back = card.back;
					partOfSpeech = card.part_of_speech;
					pronunciation = card.pronunciation;
					example = card.example;
					source = card.source;
					tagText = card.tags.join(', ');
				}
			}
			loading = false;
		})().catch((e) => {
			error = e instanceof Error ? e.message : String(e);
			loading = false;
		});
	});

	function submit(event: SubmitEvent) {
		event.preventDefault();
		save(false);
	}

	async function save(allowDuplicate: boolean) {
		duplicate = false;
		if (!front.trim() || !back.trim()) {
			error = 'Front and back are required.';
			return;
		}
		saving = true;
		error = '';
		const input = {
			front: front.trim(),
			back: back.trim(),
			part_of_speech: partOfSpeech.trim(),
			pronunciation: pronunciation.trim(),
			example: example.trim(),
			source: source.trim(),
			tags: parseTags(tagText)
		};
		try {
			if (id) await updateCard(id, input);
			else if (!(await createCard(input, Date.now(), allowDuplicate))) {
				duplicate = true;
				saving = false;
				return;
			}
			await goto(resolve('/cards'));
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
			saving = false;
		}
	}
</script>

<div class="page">
	<a class="back" href={resolve('/cards')}>Cards</a>
	<h1 class="large-title">{id ? 'Edit card' : 'New card'}</h1>

	{#if notFound}
		<p class="secondary">This card no longer exists.</p>
	{:else if !loading}
		<form onsubmit={submit}>
			<label>
				Front <input
					bind:value={front}
					oninput={() => (duplicate = false)}
					required
					lang="es"
					autocapitalize="none"
				/>
			</label>
			<label>Back <input bind:value={back} required /></label>
			<label>Part of speech <input bind:value={partOfSpeech} placeholder="noun, verb…" /></label>
			<label>Pronunciation <input bind:value={pronunciation} /></label>
			<label>Example <textarea rows="2" bind:value={example}></textarea></label>
			<label>Source <input bind:value={source} placeholder="Class on 16 Dec" /></label>
			<label>Tags <input bind:value={tagText} placeholder="Separate with commas" /></label>
			{#if error}<p role="alert">{error}</p>{/if}
			{#if duplicate}
				<p role="alert">You already have this card</p>
				<button type="button" disabled={saving} onclick={() => save(true)}>Add anyway</button>
			{/if}
			<button class="primary" type="submit" disabled={saving}>Save</button>
		</form>
	{/if}
</div>

<style>
	.back {
		display: inline-block;
		padding: 10px 0;
		text-decoration: none;
		color: var(--text-secondary);
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 4px;
		font-size: 13px;
		color: var(--text-secondary);
	}
	input,
	textarea {
		font: inherit;
		font-size: 17px;
		color: var(--text);
		min-height: 44px;
		border-radius: 12px;
		border: 0;
		background: var(--soft);
		padding: 10px 12px;
	}
	[role='alert'] {
		color: var(--danger);
		margin: 0;
	}
</style>
