/// <reference lib="webworker" />
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { SqliteHost } from './host';
import type { WorkerRequest, WorkerResponse } from './protocol';

let hostPromise: Promise<SqliteHost> | null = null;

function getHost(): Promise<SqliteHost> {
	hostPromise ??= sqlite3InitModule().then((sqlite3) => new SqliteHost(sqlite3));
	return hostPromise;
}

/** How long to wait for a closing app instance to release the database (ms). */
const LOCK_WAIT_MS = 4000;

/**
 * Hold a Web Lock for this worker's lifetime. A new app instance waits for the old one's lock
 * (released when its worker ends) before opening OPFS, instead of failing on its locked files.
 * Returns how long it waited, or null if it gave up.
 */
async function acquireDbLock(): Promise<number | null> {
	const locks = (navigator as Navigator & { locks?: LockManager }).locks;
	if (!locks) return 0;
	const t0 = Date.now();
	const got = new Promise<number>((resolve) => {
		void locks.request('langapp-db', () => {
			resolve(Date.now() - t0);
			return new Promise<void>(() => {}); // held until the worker ends
		});
	});
	const timeout = new Promise<null>((r) => setTimeout(() => r(null), LOCK_WAIT_MS));
	return Promise.race([got, timeout]);
}

async function handle(req: WorkerRequest): Promise<unknown> {
	const host = await getHost();
	switch (req.op) {
		case 'openMain': {
			const waited = await acquireDbLock();
			const res = await host.openMain({ persist: req.persist });
			const note =
				waited === null
					? `waited ${LOCK_WAIT_MS}ms for another app instance, gave up`
					: waited > 50
						? `waited ${waited}ms for another app instance`
						: '';
			if (note) res.fallbackReason = res.fallbackReason ? `${note}; ${res.fallbackReason}` : note;
			return res;
		}
		case 'openBytes':
			return host.openBytes(req.bytes);
		case 'all':
			return host.all(req.handle, req.sql, req.params);
		case 'run':
			return host.run(req.handle, req.sql, req.params);
		case 'exec':
			return host.exec(req.handle, req.sql);
		case 'export':
			return host.export(req.handle);
		case 'close':
			return host.close(req.handle);
	}
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
	const req = event.data;
	let res: WorkerResponse;
	let transfer: Transferable[] = [];
	try {
		const result = await handle(req);
		if (result instanceof Uint8Array) transfer = [result.buffer];
		res = { id: req.id, ok: true, result };
	} catch (e) {
		res = { id: req.id, ok: false, error: e instanceof Error ? e.message : String(e) };
	}
	self.postMessage(res, transfer);
};
