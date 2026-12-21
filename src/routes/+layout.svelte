<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import TabBar from '#lib/components/TabBar.svelte';
	import ReconnectBanner from '#lib/components/ReconnectBanner.svelte';
	import { startAutoSync } from '#lib/sync/index.js';
	import { installGlobalLogging, logInfo } from '#lib/debug/index.js';
	import { requestPersistence } from '#lib/storage/browser.js';

	let { children } = $props();

	/**
	 * Route paths (like '/review') that use the whole screen: no tab bar and `--tabbar-height` is 0.
	 * There `<main>` is a flex column filling the screen under the Sync paused badge,
	 * so the page's root element takes `flex: 1; min-height: 0` instead of a `100dvh` height.
	 */
	const FULL_SCREEN: string[] = ['/review', '/talk/chat'];
	const fullScreen = $derived(FULL_SCREEN.includes(page.route.id ?? ''));

	installGlobalLogging();
	afterNavigate(({ to }) => {
		if (to?.url) logInfo('nav', to.url.pathname);
	});
	onMount(() => {
		// Ask the browser to keep our data (Safari may otherwise clear it).
		void requestPersistence();
		return startAutoSync();
	});
</script>

<div class="shell" class:full-screen={fullScreen}>
	<ReconnectBanner />
	<main>
		{@render children()}
	</main>
	{#if !fullScreen}<TabBar />{/if}
</div>

<style>
	.shell {
		display: contents;
	}
	.full-screen {
		--tabbar-height: 0px;
		display: flex;
		flex-direction: column;
		height: 100dvh;
	}
	.full-screen main {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
</style>
