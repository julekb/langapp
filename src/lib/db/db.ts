import type { SqlParams, StorageMode } from './types';

/** What repositories need to run SQL. */
export interface SqlRunner {
	all<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>;
	/** Run one statement; resolves with the number of rows changed. */
	run(sql: string, params?: SqlParams): Promise<number>;
	/** Run several statements without parameters (migrations). */
	exec(sql: string): Promise<void>;
	/** Run `fn` in one transaction. Rolls back if it throws. */
	transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T>;
}

/** Low-level connection, implemented by the worker client and by tests. */
export interface Backend {
	all(sql: string, params: SqlParams): Promise<Record<string, unknown>[]>;
	run(sql: string, params: SqlParams): Promise<number>;
	exec(sql: string): Promise<void>;
	export(): Promise<Uint8Array>;
	close(): Promise<void>;
}

/**
 * One database connection. Calls run one at a time, so a transaction is never
 * interleaved with other callers.
 */
export class Db implements SqlRunner {
	private tail: Promise<unknown> = Promise.resolve();

	constructor(
		private backend: Backend,
		/** 'opfs' and 'idb' keep data across reloads; 'memory' loses it. */
		readonly storage: StorageMode,
		/** Why OPFS was not used, when storage is 'memory' by fallback. */
		readonly fallbackReason?: string
	) {}

	/** True when data will not survive closing the tab. */
	get isMemoryOnly(): boolean {
		return this.storage === 'memory';
	}

	/** Called after every write (run, exec, a transaction that wrote something). */
	onWrite: (() => void) | null = null;
	private writeListeners = new Set<() => void>();

	/** Also called after every write; returns unsubscribe. */
	addWriteListener(fn: () => void): () => void {
		this.writeListeners.add(fn);
		return () => this.writeListeners.delete(fn);
	}

	private notify() {
		this.onWrite?.();
		for (const fn of this.writeListeners) fn();
	}

	private wrote<T>(p: Promise<T>): Promise<T> {
		return p.then((v) => {
			this.notify();
			return v;
		});
	}

	private enqueue<T>(job: () => Promise<T>): Promise<T> {
		const result = this.tail.then(job, job);
		this.tail = result.catch(() => undefined);
		return result;
	}

	all<T = Record<string, unknown>>(sql: string, params: SqlParams = []): Promise<T[]> {
		return this.enqueue(() => this.backend.all(sql, params)) as Promise<T[]>;
	}

	run(sql: string, params: SqlParams = []): Promise<number> {
		return this.wrote(this.enqueue(() => this.backend.run(sql, params)));
	}

	exec(sql: string): Promise<void> {
		return this.wrote(this.enqueue(() => this.backend.exec(sql)));
	}

	async transaction<T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> {
		let wrote = false;
		const out = await this.enqueue(async () => {
			const b = this.backend;
			const tx: SqlRunner = {
				all: (sql, params = []) => b.all(sql, params) as Promise<never>,
				run: (sql, params = []) => {
					wrote = true;
					return b.run(sql, params);
				},
				exec: (sql) => {
					wrote = true;
					return b.exec(sql);
				},
				// Already inside a transaction: join it.
				transaction: (inner) => inner(tx)
			};
			await b.exec('BEGIN IMMEDIATE');
			try {
				const result = await fn(tx);
				await b.exec('COMMIT');
				return result;
			} catch (e) {
				await b.exec('ROLLBACK').catch(() => undefined);
				throw e;
			}
		});
		if (wrote) this.notify();
		return out;
	}

	/** The whole database as a SQLite file. */
	exportBytes(): Promise<Uint8Array> {
		return this.enqueue(() => this.backend.export());
	}

	close(): Promise<void> {
		return this.enqueue(() => this.backend.close());
	}
}
