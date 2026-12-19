import type { SqlRunner } from '../db/db';

type Row = Record<string, unknown>;
type Value = string | number | null;

interface TableSpec {
	table: string;
	key: string;
	/** Rows are never changed once written: the merge is a union by key. */
	appendOnly?: boolean;
}

/** Tables that sync. `local_meta` stays on the device. */
export const SYNC_TABLES: TableSpec[] = [
	{ table: 'cards', key: 'id' },
	{ table: 'card_state', key: 'card_id' },
	{ table: 'settings', key: 'key' },
	{ table: 'notes', key: 'id' },
	{ table: 'topics', key: 'id' },
	{ table: 'writing_attempts', key: 'id' },
	{ table: 'conversations', key: 'id' },
	{ table: 'conversation_messages', key: 'id' },
	{ table: 'review_logs', key: 'id', appendOnly: true }
];

export interface MergeSummary {
	/** Rows added or replaced in the local database. */
	changed: number;
}

/** Stable text for comparing two rows with the same `updated_at`. */
const fingerprint = (row: Row) =>
	JSON.stringify(
		Object.keys(row)
			.sort()
			.map((k) => [k, row[k]])
	);

/** True when `remote` should replace `local`: newer wins, a tie goes to the larger row so both devices agree. */
function remoteWins(local: Row, remote: Row): boolean {
	const l = Number(local.updated_at);
	const r = Number(remote.updated_at);
	if (r !== l) return r > l;
	return fingerprint(remote) > fingerprint(local);
}

/**
 * Merge the rows of `remote` into `local` (one transaction). Rows are matched
 * by id; the newest `updated_at` wins and review logs are a union. Merging is
 * symmetric, so two devices that merge each other's data end up identical.
 */
export async function mergeInto(local: SqlRunner, remote: SqlRunner): Promise<MergeSummary> {
	let changed = 0;
	const remoteRows = new Map<string, Row[]>();
	for (const { table } of SYNC_TABLES) {
		remoteRows.set(table, await remote.all<Row>(`SELECT * FROM ${table}`));
	}
	await local.transaction(async (tx) => {
		for (const { table, key, appendOnly } of SYNC_TABLES) {
			const mine = new Map<unknown, Row>();
			for (const row of await tx.all<Row>(`SELECT * FROM ${table}`)) mine.set(row[key], row);
			for (const row of remoteRows.get(table)!) {
				const existing = mine.get(row[key]);
				if (existing && (appendOnly || !remoteWins(existing, row))) continue;
				const cols = Object.keys(row);
				const updates = cols.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`);
				await tx.run(
					`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
					 ON CONFLICT(${key}) DO UPDATE SET ${updates.join(', ')}`,
					cols.map((c) => row[c] as Value)
				);
				changed++;
			}
		}
	});
	return { changed };
}

/** Number of rows in all synced tables (0 means a fresh device). */
export async function countRows(db: SqlRunner): Promise<number> {
	let total = 0;
	for (const { table } of SYNC_TABLES) {
		total += (await db.all<{ n: number }>(`SELECT count(*) AS n FROM ${table}`))[0].n;
	}
	return total;
}

/** True when anything was written at or after `since` (epoch ms). */
export async function hasChangesSince(db: SqlRunner, since: number): Promise<boolean> {
	for (const { table } of SYNC_TABLES) {
		const col = table === 'review_logs' ? 'reviewed_at' : 'updated_at';
		const rows = await db.all(`SELECT 1 FROM ${table} WHERE ${col} >= ? LIMIT 1`, [since]);
		if (rows.length) return true;
	}
	return false;
}
