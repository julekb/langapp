/**
 * A copy of the database file in IndexedDB. It keeps data when OPFS cannot be opened (seen on
 * iOS when an app instance that is closing still holds the OPFS lock): the app then runs from
 * this copy, and the next time OPFS opens, changes made meanwhile are merged back.
 */

export interface Snapshot {
	bytes: Uint8Array;
	savedAt: number;
	/** True when written while running without OPFS: it has changes OPFS lacks. */
	fromFallback: boolean;
}

const DB_NAME = 'langapp-snapshot';
const STORE = 'files';
const KEY = 'main';

export const snapshotsSupported = () => typeof indexedDB !== 'undefined';

function openIdb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
		req.onblocked = () => reject(new Error('IndexedDB open blocked'));
	});
}

async function withStore<T>(
	mode: IDBTransactionMode,
	fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await openIdb();
	try {
		return await new Promise<T>((resolve, reject) => {
			const tx = db.transaction(STORE, mode);
			const req = fn(tx.objectStore(STORE));
			tx.oncomplete = () => resolve(req.result);
			tx.onerror = () => reject(tx.error ?? req.error);
			tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
		});
	} finally {
		db.close();
	}
}

export async function readSnapshot(): Promise<Snapshot | null> {
	if (!snapshotsSupported()) return null;
	const v = await withStore<Snapshot | undefined>('readonly', (s) => s.get(KEY));
	return v && v.bytes instanceof Uint8Array && v.bytes.byteLength ? v : null;
}

export async function writeSnapshot(snap: Snapshot): Promise<void> {
	if (!snapshotsSupported()) return;
	await withStore('readwrite', (s) => s.put(snap, KEY));
}

/** Calls `save` once after a burst of writes, and right away when the app is hidden. */
export function createSnapshotScheduler(save: () => Promise<void>, delayMs = 2000) {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let dirty = false;
	let running: Promise<void> | null = null;

	async function flush(): Promise<void> {
		if (timer) clearTimeout(timer);
		timer = null;
		if (running) await running;
		if (!dirty) return;
		dirty = false;
		running = save().finally(() => (running = null));
		await running;
	}

	return {
		markDirty() {
			dirty = true;
			if (!timer) timer = setTimeout(() => void flush().catch(() => {}), delayMs);
		},
		flush
	};
}
