<!--
@component A pill button. Put several in a `<div class="chips">`.
Pass `selected` (true or false) for a filter or choice; leave it out for a plain action. Other attributes go to the button.
`<Chip selected={filter === 'due'} onclick={() => (filter = 'due')}>Due</Chip>`
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Props = HTMLButtonAttributes & { selected?: boolean; children: Snippet };

	let { selected, children, class: extra, ...rest }: Props = $props();
</script>

<button type="button" {...rest} class={['chip', { selected }, extra]} aria-pressed={selected}>
	{@render children()}
</button>

<style>
	.chip {
		min-height: 44px;
		padding: 0 14px;
		border: 1px solid var(--divider);
		border-radius: 999px;
		background: var(--bg);
		color: var(--text);
		font-size: 15px;
	}
	.chip.selected {
		background: var(--primary);
		border-color: var(--primary);
		color: var(--primary-text);
	}
	.chip:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
