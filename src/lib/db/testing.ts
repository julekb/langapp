import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import { Db } from './db';
import { SqliteHost } from './host';
import { migrate, MIGRATIONS } from './migrations';

let hostPromise: Promise<SqliteHost> | null = null;

/** Shared in-process host for unit tests (Node). Not used by the app. */
export function getTestHost(): Promise<SqliteHost> {
	hostPromise ??= sqlite3InitModule().then((s) => new SqliteHost(s));
	return hostPromise;
}

function dbFor(host: SqliteHost, handle: number): Db {
	return new Db(
		{
			all: async (sql, params) => host.all(handle, sql, params),
			run: async (sql, params) => host.run(handle, sql, params),
			exec: async (sql) => host.exec(handle, sql),
			export: async () => host.export(handle),
			close: async () => host.close(handle)
		},
		'memory'
	);
}

async function openEmptyDb(): Promise<Db> {
	const sqlite3 = await sqlite3InitModule();
	const host = new SqliteHost(sqlite3);
	const { handle } = await host.openMain({ persist: false });
	return dbFor(host, handle);
}

/** A fresh, migrated in-memory database. */
export async function openTestDb(): Promise<Db> {
	const db = await openEmptyDb();
	await migrate(db);
	return db;
}

/** An empty database as an older version of the app left it. Fill it with SQL, not with repos. */
export async function openOldTestDb(version: number): Promise<Db> {
	const db = await openEmptyDb();
	await db.exec('CREATE TABLE local_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
	for (const sql of MIGRATIONS.slice(0, version)) await db.exec(sql);
	await db.run("INSERT INTO local_meta VALUES ('schema_version', ?)", [String(version)]);
	return db;
}

/** Open a database from file bytes in the test host, like `openDbFromBytes`. */
export async function openTestDbFromBytes(bytes: Uint8Array): Promise<Db> {
	const host = await getTestHost();
	const db = dbFor(host, host.openBytes(bytes));
	await migrate(db);
	return db;
}
