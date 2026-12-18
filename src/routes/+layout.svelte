<script lang="ts">
	import './layout.css';
	import { onMount } from 'svelte';
	import TabBar from '#lib/components/TabBar.svelte';
	import { startAutoSync } from '#lib/sync/index.js';

	let { children } = $props();

	onMount(() => startAutoSync());
</script>

<main>
	{@render children()}
</main>
<TabBar />
