<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { Note, Topic } from '#lib/db/index.js';
	import { getNoteWithTopics } from '#lib/notes/index.js';

	let note = $state<Note | null>(null);
	let topics = $state<Topic[]>([]);
	let loaded = $state(false);
	let error = $state('');

	$effect(() => {
		const id = page.params.id ?? '';
		(async () => {
			try {
				const found = await getNoteWithTopics(id);
				note = found?.note ?? null;
				topics = found?.topics ?? [];
			} catch (e) {
				error = e instanceof Error ? e.message : String(e);
			} finally {
				loaded = true;
			}
		})();
	});
</script>

<div class="page">
	<a class="back" href={resolve('/notes')}>Notes</a>
	{#if error}
		<p role="alert">Could not load note: {error}</p>
	{:else if loaded && !note}
		<p class="secondary">Note not found.</p>
	{:else if note}
		<h1 class="large-title">{note.title}</h1>
		<h2>Topics</h2>
		{#if topics.length === 0}
			<p class="secondary">No topics saved for this note.</p>
		{/if}
		{#each topics as t (t.id)}
			<section>
				<h3>{t.name}</h3>
				<p>{t.summary}</p>
				{#if t.examples.length}
					<ul>
						{#each t.examples as ex, i (i)}
							<li>{ex}</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/each}
	{/if}
</div>

<style>
	.back {
		color: var(--text-secondary);
		text-decoration: none;
	}
	h2 {
		font-size: 20px;
		margin: 24px 0 8px;
	}
	h3 {
		margin: 16px 0 4px;
	}
	section {
		border-bottom: 1px solid var(--divider);
		padding-bottom: 12px;
	}
</style>
