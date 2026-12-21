<!--
@component The line icons of the app, drawn in the current text colour. Decorative: give the button or link around it an `aria-label`.
`<Icon name="plus" size={22} />`
-->
<script module lang="ts">
	const PATHS = {
		today: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4',
		cards: 'M5 7h14v11H5zM8 4h8',
		write: 'M4 20l4-1 11-11-3-3L5 16zM14 7l3 3',
		talk: 'M4 5h16v11H9l-5 4z',
		x: 'M6 6l12 12M18 6L6 18',
		mic: 'M9 4h6v9H9zM6 11a6 6 0 0 0 12 0M12 17v3',
		send: 'M12 19V5M6 11l6-6 6 6',
		stop: 'M7 7h10v10H7z',
		plus: 'M12 5v14M5 12h14',
		back: 'M15 5l-7 7 7 7'
	};
	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	let { name, size = 24 }: { name: IconName; size?: number } = $props();
</script>

<svg
	viewBox="0 0 24 24"
	width={size}
	height={size}
	fill="none"
	stroke="currentColor"
	stroke-width="1.7"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
>
	<path d={PATHS[name]} />
</svg>
