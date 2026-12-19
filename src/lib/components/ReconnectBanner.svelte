<script lang="ts">
	import { onMount } from 'svelte';
	import { googleAuth, isGoogleError, type AuthStatus } from '#lib/google/index.js';
	import { requestSync } from '#lib/sync/index.js';

	let status = $state<AuthStatus>(googleAuth.status);
	let message = $state('');

	onMount(() => {
		status = googleAuth.status;
		const off = googleAuth.onStatusChange((s) => (status = s));
		return () => {
			off();
		};
	});

	// connect() must run straight from the tap, before any await, or iOS blocks Google's window.
	function reconnect() {
		message = '';
		googleAuth.connect().then(requestSync, (e) => {
			message = isGoogleError(e, 'offline')
				? 'You seem to be offline. Try again when you are connected.'
				: 'Google sign-in did not finish. Try again.';
		});
	}
</script>

{#if status === 'needs-reconnect'}
	<div class="banner" role="status" data-testid="reconnect-banner">
		<span>Google Drive sync is paused.</span>
		<button type="button" onclick={reconnect}>Reconnect</button>
		{#if message}<p class="msg">{message}</p>{/if}
	</div>
{/if}

<style>
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		max-width: 480px;
		margin: calc(8px + env(safe-area-inset-top)) auto 0;
		padding: 10px 12px 10px 16px;
		border-radius: 12px;
		background: var(--soft);
	}
	button {
		min-height: 40px;
		padding: 0 16px;
		border-radius: 10px;
		background: var(--primary);
		color: var(--primary-text);
		cursor: pointer;
	}
	.msg {
		width: 100%;
		margin: 0;
		color: #b00020;
	}
</style>
