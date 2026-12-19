/** Keep the screen on while hands-free runs. No-op where unsupported. */

interface SentinelLike {
	release(): Promise<void>;
}
interface WakeLockLike {
	request(type: 'screen'): Promise<SentinelLike>;
}

export interface WakeLock {
	/** Request the lock and re-acquire it when the tab becomes visible again. */
	request(): Promise<void>;
	release(): Promise<void>;
}

export function wakeLock(): WakeLock {
	const api = (): WakeLockLike | null =>
		typeof navigator !== 'undefined' && 'wakeLock' in navigator
			? (navigator as unknown as { wakeLock: WakeLockLike }).wakeLock
			: null;
	let sentinel: SentinelLike | null = null;
	let wanted = false;

	const acquire = async () => {
		const w = api();
		if (!w || sentinel) return;
		try {
			sentinel = await w.request('screen');
		} catch {
			sentinel = null; // denied or hidden: best effort
		}
	};
	// Browsers drop the lock when the page is hidden; take it again on return.
	const onVisible = () => {
		if (document.visibilityState === 'visible' && wanted) {
			sentinel = null;
			void acquire();
		}
	};
	return {
		async request() {
			if (!api()) return;
			if (!wanted) document.addEventListener('visibilitychange', onVisible);
			wanted = true;
			await acquire();
		},
		async release() {
			if (wanted) document.removeEventListener('visibilitychange', onVisible);
			wanted = false;
			const s = sentinel;
			sentinel = null;
			try {
				await s?.release();
			} catch {
				/* ignore */
			}
		}
	};
}
