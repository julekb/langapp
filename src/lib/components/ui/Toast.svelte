<!--
@component A short message above the tab bar with one optional action. The page decides when it shows and for how long.
Set the CSS variable `--toast-offset` on an ancestor to lift it over a bottom button (default 12px).
`{#if deleted}<Toast message="Deleted “casa”" action="Undo" onaction={undo} />{/if}`
-->
<script lang="ts">
	let { message, action, onaction }: { message: string; action?: string; onaction?: () => void } =
		$props();
</script>

<div class="toast" role="status">
	<span>{message}</span>
	{#if action}<button type="button" onclick={onaction}>{action}</button>{/if}
</div>

<style>
	.toast {
		position: fixed;
		left: 16px;
		right: 16px;
		bottom: calc(var(--tabbar-height) + var(--toast-offset, 12px) + env(safe-area-inset-bottom));
		max-width: 448px;
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 52px;
		padding: 4px 8px 4px 16px;
		border-radius: 12px;
		background: var(--primary);
		color: var(--primary-text);
		overflow-wrap: anywhere;
	}
	span {
		min-width: 0;
	}
	button {
		padding: 0 12px;
		background: none;
		color: var(--primary-text);
		font-weight: 600;
	}
</style>
