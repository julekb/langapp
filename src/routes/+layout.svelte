<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import TabBar from '#lib/components/TabBar.svelte';
	import ReconnectBanner from '#lib/components/ReconnectBanner.svelte';
	import { startAutoSync } from '#lib/sync/index.js';
	import { installGlobalLogging, logInfo } from '#lib/debug/index.js';

	let { children } = $props();

	installGlobalLogging();
	afterNavigate(({ to }) => {
		if (to?.url) logInfo('nav', to.url.pathname);
	});
	onMount(() => startAutoSync());
</script>

<ReconnectBanner />
<main>
	{@render children()}
</main>
<TabBar />
