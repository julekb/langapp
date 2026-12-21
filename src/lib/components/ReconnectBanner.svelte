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
		<span class="dot" aria-hidden="true"></span>
		<span>Sync paused</span>
		<button type="button" onclick={reconnect}>Reconnect</button>
		{#if message}<p class="msg">{message}</p>{/if}
	</div>
{/if}

<style>
	/* A quiet badge, not a banner: changes are saved locally and sync resumes after one tap. */
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		width: fit-content;
		max-width: 480px;
		margin: calc(6px + env(safe-area-inset-top)) auto 0;
		padding: 4px 4px 4px 12px;
		border-radius: 999px;
		background: var(--soft);
		color: var(--text-secondary);
		font-size: 14px;
	}
	.dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #d98e04;
	}
	button {
		min-height: 32px;
		padding: 0 12px;
		border-radius: 999px;
		background: var(--primary);
		color: var(--primary-text);
		font-size: 14px;
		cursor: pointer;
	}
	.msg {
		width: 100%;
		margin: 0 8px 4px 0;
		color: var(--danger);
	}
</style>
