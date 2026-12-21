import type { SqlRunner } from '../db/db';
import type { Db } from '../db/db';
import { DATA_TABLES, upsertRow } from '../db/tables';
import { toCsv } from './csv';
import { IMPORT_FIELDS } from './import';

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

type Row = Record<string, unknown>;

/**
 * Bring `target` back to the contents of a backup file, in one transaction (on
 * failure nothing changes). `local_meta` (device id, sync state) is kept. The
 * backup is migrated to the current schema first.
 *
 * It counts as an edit made now, so the restored rows win over older ones when
 * other devices sync. Rows that are not in the backup are soft deleted; tables
 * that cannot soft delete keep them. Review logs are only ever added.
 */
export async function restoreBackup(
	target: SqlRunner,
	bytes: Uint8Array,
	open: OpenFromBytes,
	{ now = Date.now() }: { now?: number } = {}
): Promise<BackupSummary> {
	// Later than the versions we know of, even if they come from a clock that is ahead.
	const stamp = (...known: (Row | undefined)[]) =>
		Math.max(now, ...known.map((row) => (row ? Number(row.updated_at) + 1 : 0)));

	const backup = await openBackup(bytes, open);
	try {
		const data = new Map<string, Row[]>();
		for (const { table } of DATA_TABLES) {
			data.set(table, await backup.all(`SELECT * FROM ${table}`));
		}
		await target.transaction(async (tx) => {
			for (const spec of DATA_TABLES) {
				const { table, key, appendOnly } = spec;
				const present = new Map<unknown, Row>();
				for (const row of await tx.all<Row>(`SELECT * FROM ${table}`)) present.set(row[key], row);
				for (const row of data.get(table)!) {
					const existing = present.get(row[key]);
					present.delete(row[key]);
					if (!appendOnly) {
						await upsertRow(tx, spec, { ...row, updated_at: stamp(row, existing) });
					} else if (!existing) {
						await upsertRow(tx, spec, row);
					}
				}
				// What is left is not in the backup.
				for (const row of present.values()) {
					if (row.deleted_at !== null) continue; // no such column, or already deleted
					const t = stamp(row);
					await upsertRow(tx, spec, { ...row, deleted_at: t, updated_at: t });
				}
			}
		});
		return await summarize(backup);
	} finally {
		await backup.close();
	}
}
