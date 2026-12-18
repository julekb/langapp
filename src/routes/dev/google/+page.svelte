<script lang="ts">
	const dev = import.meta.env.DEV;
	import { drive, googleAuth, googleConfig } from '#lib/google/index.js';

	void googleConfig.load();
	let log = $state<string[]>([]);
	const say = (m: string) => (log = [...log, m]);

	async function run(label: string, fn: () => Promise<unknown>) {
		try {
			say(`${label}: ${JSON.stringify(await fn())}`);
		} catch (e) {
			say(`${label} failed: ${e instanceof Error ? e.message : String(e)}`);
		}
	}

	async function roundTrip() {
		const bytes = new TextEncoder().encode(`hello ${new Date().toISOString()}`);
		const existing = await drive.find();
		const meta = existing ? await drive.update(existing.id, bytes) : await drive.create(bytes);
		say(`uploaded: ${JSON.stringify(meta)}`);
		const back = new TextDecoder().decode(await drive.download(meta.id));
		say(`downloaded: ${back}`);
	}
</script>

<main class="dev">
	<h1>Google check</h1>
	{#if !dev}
		<p>This page is only available in development.</p>
	{:else}
		<p>Client ID set: {googleAuth.configured}. Status: {googleAuth.status}</p>
		<p>
			<button onclick={() => run('connect', async () => (await googleAuth.connect(), 'ok'))}>
				Connect
			</button>
			<button onclick={() => run('round trip', roundTrip)}>Upload and download test file</button>
			<button onclick={() => run('disconnect', () => googleAuth.disconnect())}>Disconnect</button>
		</p>
		<pre>{log.join('\n')}</pre>
	{/if}
</main>

<style>
	.dev {
		padding: 16px;
	}
	button {
		min-height: 44px;
		margin: 4px;
	}
</style>
