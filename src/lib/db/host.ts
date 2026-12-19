import type { Sqlite3Static, Database as OO1Database } from '@sqlite.org/sqlite-wasm';
import type { SqlParams, StorageMode } from './types';

/**
 * Synchronous owner of the SQLite connections. It runs inside the Web Worker
 * in the browser and directly in Node in unit tests, so both share one code path.
 */
export class SqliteHost {
	private dbs = new Map<number, OO1Database>();
	private nextHandle = 1;
	private mainHandle: number | null = null;

	constructor(private sqlite3: Sqlite3Static) {}

	/** Open the main database. Tries OPFS, falls back to memory. */
	async openMain(
		options: { persist?: boolean; filename?: string; retryDelaysMs?: number[] } = {}
	): Promise<{ handle: number; mode: StorageMode; fallbackReason?: string }> {
		if (this.mainHandle !== null) {
			return { handle: this.mainHandle, mode: this.mode! };
		}
		const filename = options.filename ?? '/langapp.sqlite3';
		let fallbackReason: string | undefined;
		if (options.persist !== false) {
			// The pool can be briefly locked by an app instance that is still closing (seen on iOS),
			// so try a few times before falling back to memory.
			const delays = options.retryDelaysMs ?? [300, 1000, 2500];
			const failures: string[] = [];
			for (let attempt = 0; attempt <= delays.length; attempt++) {
				try {
					const pool = await this.sqlite3.installOpfsSAHPoolVfs({ name: 'langapp-sahpool' });
					const db = new pool.OpfsSAHPoolDb(filename);
					this.mainHandle = this.register(db);
					this.mode = 'opfs';
					return {
						handle: this.mainHandle,
						mode: 'opfs',
						fallbackReason: failures.length ? `opened after: ${failures.join('; ')}` : undefined
					};
				} catch (e) {
					failures.push(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
					if (attempt < delays.length) await new Promise((r) => setTimeout(r, delays[attempt]));
				}
			}
			fallbackReason = failures.join('; ');
		}
		this.mainHandle = this.register(new this.sqlite3.oo1.DB(':memory:', 'c'));
		this.mode = 'memory';
		return { handle: this.mainHandle, mode: 'memory', fallbackReason };
	}

	private mode: StorageMode | null = null;

	private register(db: OO1Database): number {
		const handle = this.nextHandle++;
		this.dbs.set(handle, db);
		return handle;
	}

	private get(handle: number): OO1Database {
		const db = this.dbs.get(handle);
		if (!db) throw new Error(`Database ${handle} is closed`);
		return db;
	}

	all(handle: number, sql: string, params: SqlParams = []): Record<string, unknown>[] {
		return this.get(handle).exec({
			sql,
			bind: params,
			rowMode: 'object',
			returnValue: 'resultRows'
		}) as Record<string, unknown>[];
	}

	/** Run one statement, return rows changed. */
	run(handle: number, sql: string, params: SqlParams = []): number {
		const db = this.get(handle);
		db.exec({ sql, bind: params });
		return db.changes();
	}

	/** Run several statements separated by semicolons, without parameters. */
	exec(handle: number, sql: string): void {
		this.get(handle).exec(sql);
	}

	export(handle: number): Uint8Array {
		return this.sqlite3.capi.sqlite3_js_db_export(this.get(handle));
	}

	/** Open an in-memory database loaded from the bytes of a SQLite file. */
	openBytes(bytes: Uint8Array): number {
		const db = new this.sqlite3.oo1.DB(':memory:', 'c');
		try {
			const p = this.sqlite3.wasm.allocFromTypedArray(bytes);
			const rc = this.sqlite3.capi.sqlite3_deserialize(
				db.pointer!,
				'main',
				p,
				bytes.byteLength,
				bytes.byteLength,
				this.sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE |
					this.sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE
			);
			db.checkRc(rc);
			// Fail early on files that are not SQLite databases.
			db.exec('SELECT count(*) FROM sqlite_master');
		} catch (e) {
			db.close();
			throw e;
		}
		return this.register(db);
	}

	close(handle: number): void {
		const db = this.dbs.get(handle);
		if (!db) return;
		db.close();
		this.dbs.delete(handle);
		if (handle === this.mainHandle) this.mainHandle = null;
	}
}
