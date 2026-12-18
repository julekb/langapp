import { immutable, assets, prerendered } from '$app/manifest';
import { resolve } from '$app/paths';
import { self as sw } from '$app/service-worker';

// Build output and static files are content-addressed or listed here, so a
// change to either produces a new cache name and the old cache is dropped.
// Paths from the manifest are relative to the base; the scope is the base.
const url = (path: string) => new URL(path, sw.registration.scope).pathname;
const SHELL = resolve('/');
const ASSETS = [
	...immutable.map((f) => url(f.path)),
	...assets.map((f) => url(f.path)),
	...prerendered.map((p) => url(p.path)),
	SHELL
];

function hash(text: string): string {
	let h = 0;
	for (let i = 0; i < text.length; i++) h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
	return (h >>> 0).toString(36);
}

const CACHE = `langapp-${hash(ASSETS.join('|'))}`;

sw.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll([...new Set(ASSETS)]))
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
			const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
			if (cached) return cached;
			try {
				return await fetch(request);
			} catch (err) {
				// Offline navigation to any route: serve the SPA shell.
				if (request.mode === 'navigate') {
					const shell = await cache.match(SHELL);
					if (shell) return shell;
				}
				throw err;
			}
		})()
	);
});
