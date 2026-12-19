import type { SqlRunner } from '../db/db';
import type { Db } from '../db/db';
import { toCsv } from './csv';
import { IMPORT_FIELDS } from './import';

/** The tables that hold user data. `local_meta` stays on the device. */
const DATA_TABLES = [
	'cards',
	'card_state',
	'review_logs',
	'settings',
	'notes',
	'topics',
	'writing_attempts',
	'conversations',
	'conversation_messages'
] as const;

const SQLITE_MAGIC = 'SQLite format 3\0';

export function isSqliteFile(bytes: Uint8Array): boolean {
	if (bytes.length < SQLITE_MAGIC.length) return false;
	for (let i = 0; i < SQLITE_MAGIC.length; i++) {
		if (bytes[i] !== SQLITE_MAGIC.charCodeAt(i)) return false;
	}
	return true;
}

/** Live cards as CSV (header row, UTF-8, tags joined with "; "). Re-importable. */
export async function cardsToCsv(db: SqlRunner): Promise<string> {
	const rows = await db.all<Record<string, string>>(
		`SELECT front, back, part_of_speech, pronunciation, example, source, tags
		 FROM cards WHERE deleted_at IS NULL ORDER BY created_at, id`
	);
	const body = rows.map((r) =>
		IMPORT_FIELDS.map((f) => (f === 'tags' ? (JSON.parse(r.tags) as string[]).join('; ') : r[f]))
	);
	return toCsv([[...IMPORT_FIELDS], ...body]);
}

export interface BackupSummary {
	cards: number;
	reviewLogs: number;
}

export type OpenFromBytes = (bytes: Uint8Array) => Promise<Db>;

async function summarize(db: SqlRunner): Promise<BackupSummary> {
	const n = async (sql: string) => (await db.all<{ n: number }>(sql))[0].n;
	return {
		cards: await n('SELECT count(*) AS n FROM cards WHERE deleted_at IS NULL'),
		reviewLogs: await n('SELECT count(*) AS n FROM review_logs')
	};
}

async function openBackup(bytes: Uint8Array, open: OpenFromBytes): Promise<Db> {
	if (!isSqliteFile(bytes)) throw new Error('This is not a SQLite backup file.');
	try {
		return await open(bytes);
	} catch (e) {
		const detail = e instanceof Error ? e.message : String(e);
		throw new Error(`This file cannot be used as a backup. ${detail}`, { cause: e });
	}
}

/** What a backup file contains, for the confirm step. */
export async function inspectBackup(
	bytes: Uint8Array,
	open: OpenFromBytes
): Promise<BackupSummary> {
	const backup = await openBackup(bytes, open);
	try {
		return await summarize(backup);
	} finally {
		await backup.close();
	}
}

/**
 * Replace the data in `target` with the data in a backup file, in one
 * transaction (on failure nothing changes). `local_meta` (device id, sync
 * state) is kept. The backup is migrated to the current schema first.
 */
export async function restoreBackup(
	target: SqlRunner,
	bytes: Uint8Array,
	open: OpenFromBytes
): Promise<BackupSummary> {
	const backup = await openBackup(bytes, open);
	try {
		const data = new Map<string, Record<string, unknown>[]>();
		for (const table of DATA_TABLES) {
			data.set(table, await backup.all(`SELECT * FROM ${table}`));
		}
		await target.transaction(async (tx) => {
			for (const table of DATA_TABLES) {
				await tx.run(`DELETE FROM ${table}`);
				for (const row of data.get(table)!) {
					const cols = Object.keys(row);
					await tx.run(
						`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
						cols.map((c) => row[c] as string | number | null)
					);
				}
			}
		});
		return await summarize(backup);
	} finally {
		await backup.close();
	}
}
