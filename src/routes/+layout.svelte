<script lang="ts">
	import './layout.css';
	import TabBar from '#lib/components/TabBar.svelte';

	let { children } = $props();
</script>

<main>
	{@render children()}
</main>
<TabBar />
