<script lang="ts">
	import { resolve } from '$app/paths';
	import { formatClassDate, listNoteRows, type NoteRow } from '#lib/notes/index.js';

	let rows = $state<NoteRow[]>([]);
	let loaded = $state(false);
	let error = $state('');

	$effect(() => {
		(async () => {
			try {
				rows = await listNoteRows();
			} catch (e) {
				error = e instanceof Error ? e.message : String(e);
			} finally {
				loaded = true;
			}
		})();
	});
</script>

<div class="page">
	<div class="head">
		<h1 class="large-title">Notes</h1>
		<a class="add" href={resolve('/notes/import')}>Import notes</a>
	</div>

	{#if error}
		<p role="alert">Could not load notes: {error}</p>
	{:else if loaded && rows.length === 0}
		<p class="secondary">No notes yet. Import your first class notes.</p>
	{:else}
		<ul>
			{#each rows as { note, topicCount } (note.id)}
				<li>
					<a class="row" href={resolve('/notes/[id]', { id: note.id })}>
						<span class="text">
							<span class="title">{note.title}</span>
							<span class="meta">
								{note.class_date !== null
									? formatClassDate(note.class_date)
									: new Date(note.created_at).toLocaleDateString()} · {topicCount}
								{topicCount === 1 ? 'topic' : 'topics'}
							</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}
	.add {
		font-weight: 600;
		text-decoration: none;
		padding: 10px 0 10px 12px;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		border-bottom: 1px solid var(--divider);
	}
	.row {
		display: flex;
		min-height: 64px;
		align-items: center;
		text-decoration: none;
	}
	.text {
		display: flex;
		flex-direction: column;
	}
	.title {
		font-weight: 600;
		font-size: 17px;
	}
	.meta {
		color: var(--text-secondary);
		font-size: 15px;
	}
</style>
