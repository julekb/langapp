<!--
@component A bottom sheet with a title and a Close button, built on a modal `<dialog>`.
Close, Escape and a tap on the backdrop close it. The page behind cannot be used while it is open.
Use `bind:open`, or pass `open` and reset your own state in `onclose`. `onclose` runs after every close.
The content exists only while the sheet is open. A link to the same page should also close the sheet.
`<Sheet bind:open={adding} title="Add words"><Row title="New card" href={resolve('/cards/edit')} /></Sheet>`
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLDialogAttributes } from 'svelte/elements';

	type Props = Omit<HTMLDialogAttributes, 'open' | 'title' | 'onclose'> & {
		open?: boolean;
		title: string;
		onclose?: () => void;
		children: Snippet;
	};

	let { open = $bindable(false), title, onclose, children, ...rest }: Props = $props();

	const titleId = $props.id();
	let dialog: HTMLDialogElement | undefined = $state();
	let pressedBackdrop = false;

	$effect(() => {
		if (!dialog || open === dialog.open) return;
		if (open) dialog.showModal();
		else dialog.close();
	});

	function closed() {
		// The close event comes late: ignore it when the sheet was opened again meanwhile.
		if (dialog?.open) return;
		open = false;
		onclose?.();
	}
</script>

<dialog
	{...rest}
	bind:this={dialog}
	aria-labelledby={titleId}
	onclose={closed}
	onpointerdown={(e) => (pressedBackdrop = e.target === dialog)}
	onclick={(e) => {
		// The box covers the whole dialog, so only a tap on the backdrop targets the dialog itself.
		if (pressedBackdrop && e.target === dialog) dialog?.close();
	}}
>
	{#if open}
		<div class="box">
			<div class="head">
				<h2 id={titleId}>{title}</h2>
				<button type="button" class="close" onclick={() => dialog?.close()}>Close</button>
			</div>
			{@render children()}
		</div>
	{/if}
</dialog>

<style>
	dialog {
		width: 100%;
		max-width: 480px;
		max-height: 85dvh;
		margin: auto auto 0;
		padding: 0;
		border: 0;
		border-top: 1px solid var(--divider);
		border-radius: 20px 20px 0 0;
		background: var(--bg);
		color: var(--text);
		box-shadow: 0 -8px 40px rgb(0 0 0 / 25%);
		overscroll-behavior: contain;
	}
	dialog::backdrop {
		background: rgb(0 0 0 / 30%);
	}
	:global(html:has(dialog[open])) {
		overflow: hidden;
	}
	.box {
		padding: 14px 20px calc(20px + env(safe-area-inset-bottom));
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 8px;
	}
	h2 {
		margin: 0;
		min-width: 0;
		font-size: 16px;
		overflow-wrap: anywhere;
	}
	.close {
		padding: 0 4px;
		background: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		dialog[open] {
			animation: up 0.2s ease-out;
		}
	}
	@keyframes up {
		from {
			transform: translateY(100%);
		}
	}
</style>
