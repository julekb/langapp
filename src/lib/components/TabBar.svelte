<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';

	const tabs = [
		{ href: '/', label: 'Today', icon: 'M4 11l8-7 8 7v9H4z' },
		{ href: '/cards', label: 'Cards', icon: 'M4 6h16v12H4z M8 10h8 M8 14h5' },
		{ href: '/write', label: 'Write', icon: 'M5 19l1-4L16 5l3 3L9 18z M14 7l3 3' },
		{
			href: '/talk',
			label: 'Talk',
			icon: 'M4 5h16v11H11l-4 4v-4H4z'
		}
	] as const;

	function isActive(href: string) {
		const path = page.url.pathname;
		const home = resolve('/');
		const target = resolve(href as '/');
		return href === '/'
			? path === home || path === home.replace(/\/$/, '')
			: path.startsWith(target);
	}
</script>

<nav class="tabbar" aria-label="Main">
	{#each tabs as tab (tab.href)}
		<a
			href={resolve(tab.href)}
			class:active={isActive(tab.href)}
			aria-current={isActive(tab.href) ? 'page' : undefined}
		>
			<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
				<path
					d={tab.icon}
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linejoin="round"
					stroke-linecap="round"
				/>
			</svg>
			<span>{tab.label}</span>
		</a>
	{/each}
</nav>

<style>
	.tabbar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		background: var(--bg);
		border-top: 1px solid var(--divider);
		padding-bottom: env(safe-area-inset-bottom);
	}

	a {
		flex: 1;
		min-height: var(--tabbar-height);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		font-size: 11px;
		text-decoration: none;
		color: var(--text-secondary);
	}

	a.active {
		color: var(--text);
	}
</style>
