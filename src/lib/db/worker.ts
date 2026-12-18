/// <reference lib="webworker" />
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { SqliteHost } from './host';
import type { WorkerRequest, WorkerResponse } from './protocol';

let hostPromise: Promise<SqliteHost> | null = null;

function getHost(): Promise<SqliteHost> {
	hostPromise ??= sqlite3InitModule().then((sqlite3) => new SqliteHost(sqlite3));
	return hostPromise;
}

async function handle(req: WorkerRequest): Promise<unknown> {
	const host = await getHost();
	switch (req.op) {
		case 'openMain':
			return host.openMain({ persist: req.persist });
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
