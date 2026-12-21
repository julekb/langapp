<!--
@component One line of a list: a title, an optional grey line under it, and a chevron or a short grey text on the right.
It is a link when `href` is set (pass it through `resolve()`), otherwise a button. Other attributes go to the element.
`<Row title="Writing" sub="Last time: correct" href={resolve('/write')} />`
-->
<script lang="ts">
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	type Props = Omit<HTMLAnchorAttributes & HTMLButtonAttributes, 'title'> & {
		title: string;
		/** Grey line under the title. */
		sub?: string;
		/** Grey text on the right, instead of the chevron. */
		trailing?: string;
		/** Defaults to true when there is no `trailing`. */
		chevron?: boolean;
		/** Red title, for a destructive action. */
		danger?: boolean;
		/** A disabled row is always a button, even with `href`. */
		disabled?: boolean;
	};

	let {
		title,
		sub,
		trailing,
		chevron = trailing === undefined,
		danger = false,
		disabled = false,
		href,
		class: extra,
		...rest
	}: Props = $props();

	const link = $derived(!!href && !disabled);
</script>

<svelte:element
	this={link ? 'a' : 'button'}
	{...rest}
	class={['row', { danger }, extra]}
	href={link ? href : undefined}
	type={link ? undefined : 'button'}
	disabled={link ? undefined : disabled}
>
	<span class="text">
		<span class="title">{title}</span>
		{#if sub}<span class="sub">{sub}</span>{/if}
	</span>
	{#if trailing}<span class="trailing">{trailing}</span>{/if}
	{#if chevron}<span class="chevron" aria-hidden="true">›</span>{/if}
</svelte:element>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 58px;
		padding: 6px 0;
		border: 0;
		border-bottom: 1px solid var(--divider);
		border-radius: 0;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.row:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		overflow-wrap: anywhere;
	}
	.title {
		font-size: 16px;
		font-weight: 600;
	}
	.sub,
	.trailing,
	.chevron {
		color: var(--text-secondary);
		font-size: 15px;
	}
	.trailing {
		white-space: nowrap;
	}
	.chevron {
		font-size: 20px;
	}
	.danger .title {
		font-weight: 400;
		color: var(--danger);
	}
</style>
