<script lang="ts">
	import { resolve } from '$app/paths';
</script>

<div class="page">
	<h1 class="large-title">Cards</h1>
	<p class="secondary">Your cards will appear here.</p>
	<p><a class="import-link" href={resolve('/import')}>Import cards</a></p>
</div>

<style>
	.import-link {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
	}
</style>
