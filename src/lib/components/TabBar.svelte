<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';

	const tabs = [
		{ href: '/' as const, label: 'Today', icon: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4' },
		{ href: '/cards' as const, label: 'Cards', icon: 'M5 7h14v11H5zM8 4h8' },
		{ href: '/write' as const, label: 'Write', icon: 'M4 20l4-1 11-11-3-3L5 16zM14 7l3 3' },
		{ href: '/talk' as const, label: 'Talk', icon: 'M4 5h16v11H9l-5 4z' }
	];

	function isActive(href: string): boolean {
		const root = resolve('/');
		const path = '/' + page.url.pathname.slice(root.length).replace(/\/$/, '');
		return href === '/' ? path === '/' : path.startsWith(href);
	}
</script>

<nav aria-label="Main">
	{#each tabs as tab (tab.href)}
		<a
			href={resolve(tab.href)}
			aria-current={isActive(tab.href) ? 'page' : undefined}
			class:active={isActive(tab.href)}
		>
			<svg
				viewBox="0 0 24 24"
				width="24"
				height="24"
				fill="none"
				stroke="currentColor"
				stroke-width="1.5"
				stroke-linecap="round"
				stroke-linejoin="round"
				aria-hidden="true"
			>
				<path d={tab.icon} />
			</svg>
			<span>{tab.label}</span>
		</a>
	{/each}
</nav>

<style>
	nav {
		position: fixed;
		inset: auto 0 0 0;
		display: flex;
		background: var(--bg);
		border-top: 1px solid var(--divider);
		padding-bottom: env(safe-area-inset-bottom);
	}
	a {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		min-height: var(--tabbar-height);
		font-size: 11px;
		text-decoration: none;
		color: var(--text-secondary);
	}
	a.active {
		color: var(--text);
	}
</style>
