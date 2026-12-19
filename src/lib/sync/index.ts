import { getRepos, exportDatabase, openDbFromBytes, openMainDb } from '../db/index';
import { drive, googleAuth, googleConfig } from '../google/index';
import { createSyncEngine, type SyncEngine } from './engine';
import { syncAfterChanges } from './after-change';

export * from './engine';
export { mergeInto } from './merge';
export * from './after-change';

let engine: Promise<SyncEngine> | null = null;

/** The app's sync engine, created on first use. */
export function getSyncEngine(): Promise<SyncEngine> {
	engine ??= (async () => {
		const { meta } = await getRepos();
		const e = createSyncEngine({
			db: await openMainDb(),
			meta,
			drive,
			exportBytes: exportDatabase,
			openFromBytes: openDbFromBytes,
			isConnected: () => googleAuth.status === 'connected'
		});
		await e.loadLastSynced();
		return e;
	})();
	engine.catch(() => (engine = null));
	return engine;
}

/** Fire and forget: sync without blocking the caller or the UI. */
export function requestSync(): void {
	void getSyncEngine().then((e) => e.sync());
}

/**
 * Sync on app start, when the app goes to the background and when the network
 * returns. Call once from the root layout; returns a cleanup function.
 */
export function startAutoSync(): () => void {
	const onHidden = () => {
		if (document.visibilityState === 'hidden') requestSync();
		else if (googleAuth.status === 'needs-reconnect') {
			// Back in the app: try a silent sign-in again before asking for a tap.
			void googleAuth.restore().then(requestSync);
		}
	};
	document.addEventListener('visibilitychange', onHidden);
	window.addEventListener('online', requestSync);
	let stopAfterChange: (() => void) | undefined;
	let stopped = false;
	void Promise.all([openMainDb(), getSyncEngine()]).then(
		([db, e]) => {
			if (stopped) return;
			stopAfterChange = syncAfterChanges({
				onWrite: (fn) => db.addWriteListener(fn),
				engine: e,
				canSync: () => googleAuth.status === 'connected'
			});
		},
		() => {}
	);
	void googleConfig
		.load()
		.then(() => googleAuth.restore())
		.then(requestSync, requestSync);
	return () => {
		document.removeEventListener('visibilitychange', onHidden);
		window.removeEventListener('online', requestSync);
		stopped = true;
		stopAfterChange?.();
	};
}
