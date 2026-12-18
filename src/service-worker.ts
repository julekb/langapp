/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';
import { resolve } from '$app/paths';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `langapp-${version}`;
const toUrl = (path: string) => resolve(path as '/');
// The start URL serves the SPA shell (index.html) on Pages.
const SHELL = toUrl('/');
const ASSETS = [...immutable, ...assets].map((a) => toUrl(a.path));
ASSETS.push(SHELL);

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(ASSETS))
			.then(() => sw.skipWaiting())
	);
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => sw.clients.claim())
	);
});

sw.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== sw.location.origin) return;

	event.respondWith(
		(async () => {
			const cache = await caches.open(CACHE);
			const cached = await cache.match(request);
			if (cached) return cached;
			try {
				return await fetch(request);
			} catch (err) {
				// Offline navigation: serve the SPA shell.
				if (request.mode === 'navigate') {
					const shell = await cache.match(SHELL);
					if (shell) return shell;
				}
				throw err;
			}
		})()
	);
});
