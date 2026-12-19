import { logError, logInfo, logWarn } from '../debug/log';
import { mergeInto } from '../sync/merge';
import { Db, type Backend } from './db';
import { migrate } from './migrations';
import {
	createSnapshotScheduler,
	readSnapshot,
	snapshotsSupported,
	writeSnapshot
} from './snapshot';
import type { OpenMainResult, WorkerRequest, WorkerResponse } from './protocol';
import type { SqlParams } from './types';

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;

/** Promise-based wrapper around the database worker. */
export class WorkerClient {
	private nextId = 1;
	private pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();

	constructor(private worker: Worker) {
		worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
			const res = event.data;
			const p = this.pending.get(res.id);
			if (!p) return;
			this.pending.delete(res.id);
			if (res.ok) p.resolve(res.result as never);
			else {
				logError('db', 'Worker request failed:', res.error);
				p.reject(new Error(res.error));
			}
		};
		worker.onerror = (event) => {
			const err = new Error(event.message || 'Database worker failed');
			logError('db', err.message);
			for (const p of this.pending.values()) p.reject(err);
			this.pending.clear();
		};
	}

	request<T>(req: DistributiveOmit<WorkerRequest, 'id'>): Promise<T> {
		const id = this.nextId++;
		return new Promise<T>((resolve, reject) => {
			this.pending.set(id, { resolve: resolve as (v: never) => void, reject });
			this.worker.postMessage({ ...req, id });
		});
	}

	backend(handle: number): Backend {
		return {
			all: (sql: string, params: SqlParams) =>
				this.request<Record<string, unknown>[]>({ op: 'all', handle, sql, params }),
			run: (sql: string, params: SqlParams) =>
				this.request<number>({ op: 'run', handle, sql, params }),
			exec: (sql: string) => this.request<void>({ op: 'exec', handle, sql }),
			export: () => this.request<Uint8Array>({ op: 'export', handle }),
			close: () => this.request<void>({ op: 'close', handle })
		};
	}
}

let clientPromise: Promise<WorkerClient> | null = null;
let mainPromise: Promise<Db> | null = null;

function getClient(): Promise<WorkerClient> {
	clientPromise ??= Promise.resolve().then(() => {
		const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
		// iOS keeps the OPFS lock of a closed page's worker unless it is terminated
		// (WebKit bug 301520), which blocks the next app start from opening the database.
		if (typeof window !== 'undefined') {
			window.addEventListener('pagehide', (e) => {
				if (!e.persisted) worker.terminate();
			});
		}
		return new WorkerClient(worker);
	});
	return clientPromise;
}

/** Keep the IndexedDB copy current, and merge a copy written without OPFS back into OPFS. */
async function setUpSnapshots(db: Db, client: WorkerClient): Promise<void> {
	if (!snapshotsSupported()) return;
	const fromFallback = db.storage !== 'opfs';
	if (!fromFallback) {
		try {
			const snap = await readSnapshot();
			if (snap?.fromFallback) {
				const other = await openDbFromBytesWith(client, snap.bytes);
				try {
					const { changed } = await mergeInto(db, other);
					logInfo('db', `Merged ${changed} rows saved while OPFS was unavailable`);
				} finally {
					await other.close();
				}
			}
		} catch (e) {
			logError('db', 'Could not merge the IndexedDB copy:', e);
		}
	}
	const scheduler = createSnapshotScheduler(async () => {
		try {
			await writeSnapshot({ bytes: await db.exportBytes(), savedAt: Date.now(), fromFallback });
		} catch (e) {
			logWarn('db', 'Could not save the IndexedDB copy:', e);
		}
	});
	db.onWrite = () => scheduler.markDirty();
	if (typeof document !== 'undefined') {
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'hidden') void scheduler.flush();
		});
	}
	// Always start with a fresh copy (and clear the fallback flag after a merge).
	scheduler.markDirty();
	await scheduler.flush();
}

/**
 * The app's database, opened once and migrated. Uses OPFS when available, otherwise the
 * IndexedDB copy, otherwise memory; check `db.isMemoryOnly` to warn the user.
 */
export function openMainDb(): Promise<Db> {
	mainPromise ??= (async () => {
		const client = await getClient();
		const info = await client.request<OpenMainResult>({ op: 'openMain' });
		const detail = info.fallbackReason ? ` (${info.fallbackReason})` : '';
		let db: Db;
		if (info.mode === 'opfs') {
			db = new Db(client.backend(info.handle), 'opfs', info.fallbackReason);
			logInfo('db', `Opened: opfs${detail}`);
		} else if (snapshotsSupported()) {
			let snap = null;
			try {
				snap = await readSnapshot();
			} catch (e) {
				logError('db', 'Could not read the IndexedDB copy:', e);
			}
			const handle = snap
				? await client.request<number>({ op: 'openBytes', bytes: snap.bytes })
				: info.handle;
			db = new Db(client.backend(handle), 'idb', info.fallbackReason);
			logWarn(
				'db',
				`OPFS unavailable, using the IndexedDB copy${snap ? ` from ${new Date(snap.savedAt).toISOString()}` : ' (new)'}${detail}`
			);
		} else {
			db = new Db(client.backend(info.handle), 'memory', info.fallbackReason);
			logError('db', `Storage is memory only, data will not persist${detail}`);
		}
		await migrate(db);
		await setUpSnapshots(db, client);
		return db;
	})();
	// A failed open can be retried by the next caller.
	mainPromise.catch((e) => {
		logError('db', 'Open failed:', e);
		mainPromise = null;
	});
	return mainPromise;
}

async function openDbFromBytesWith(client: WorkerClient, bytes: Uint8Array): Promise<Db> {
	const handle = await client.request<number>({ op: 'openBytes', bytes });
	const db = new Db(client.backend(handle), 'memory');
	await migrate(db);
	return db;
}

/**
 * Open a second, in-memory database from the bytes of a SQLite file (a Drive
 * download or a backup). It is migrated to the current schema. Call
 * `db.close()` when done.
 */
export async function openDbFromBytes(bytes: Uint8Array): Promise<Db> {
	return openDbFromBytesWith(await getClient(), bytes);
}
