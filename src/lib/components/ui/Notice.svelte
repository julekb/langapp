<!--
@component A message box for an error or a piece of information. Links and buttons can go inside.
The role is `alert` for errors and `status` for info; pass `role` to change it. Other attributes go to the box.
`<Notice kind="error">No key. <a href={resolve('/settings')}>Open Settings</a></Notice>`
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	type Props = HTMLAttributes<HTMLDivElement> & { kind?: 'error' | 'info'; children: Snippet };

	let { kind = 'info', role, children, class: extra, ...rest }: Props = $props();
</script>

<div
	{...rest}
	class={['notice', kind, extra]}
	role={role ?? (kind === 'error' ? 'alert' : 'status')}
>
	{@render children()}
</div>

<style>
	.notice {
		margin: 12px 0;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--soft);
		font-size: 15px;
		overflow-wrap: anywhere;
	}
	.error {
		color: var(--danger);
	}
</style>
