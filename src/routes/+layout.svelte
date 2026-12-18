<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import TabBar from '#lib/components/TabBar.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Langapp</title>
</svelte:head>

<main class="page">
	{@render children()}
</main>
<TabBar />
