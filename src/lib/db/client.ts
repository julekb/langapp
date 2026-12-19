import { logError, logInfo } from '../debug/log';
import { Db, type Backend } from './db';
import { migrate } from './migrations';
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
	clientPromise ??= Promise.resolve(
		new WorkerClient(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
	);
	return clientPromise;
}

/**
 * The app's database, opened once and migrated. Uses OPFS when available and
 * otherwise memory; check `db.isMemoryOnly` to warn the user.
 */
export function openMainDb(): Promise<Db> {
	mainPromise ??= (async () => {
		const client = await getClient();
		const info = await client.request<OpenMainResult>({ op: 'openMain' });
		const db = new Db(client.backend(info.handle), info.mode, info.fallbackReason);
		const detail = info.fallbackReason ? ` (${info.fallbackReason})` : '';
		if (info.mode === 'memory')
			logError('db', `Storage is memory only, data will not persist${detail}`);
		else logInfo('db', `Opened: ${info.mode}${detail}`);
		await migrate(db);
		return db;
	})();
	// A failed open can be retried by the next caller.
	mainPromise.catch((e) => {
		logError('db', 'Open failed:', e);
		mainPromise = null;
	});
	return mainPromise;
}

/**
 * Open a second, in-memory database from the bytes of a SQLite file (a Drive
 * download or a backup). It is migrated to the current schema. Call
 * `db.close()` when done.
 */
export async function openDbFromBytes(bytes: Uint8Array): Promise<Db> {
	const client = await getClient();
	const handle = await client.request<number>({ op: 'openBytes', bytes });
	const db = new Db(client.backend(handle), 'memory');
	await migrate(db);
	return db;
}
