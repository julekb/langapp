import type { SqlRunner } from './db';

export interface TableSpec {
	table: string;
	/** Primary key: rows are matched by it across devices. */
	key: string;
	/** Rows are never changed once written: combining two databases is a union by key. */
	appendOnly?: boolean;
}

/**
 * The tables that hold user data, for sync and for backups. A new table must be added
 * here (a test checks it). `local_meta` is left out: it stays on the device.
 */
export const DATA_TABLES: TableSpec[] = [
	{ table: 'cards', key: 'id' },
	{ table: 'card_state', key: 'card_id' },
	{ table: 'card_state_back', key: 'card_id' },
	{ table: 'settings', key: 'key' },
	{ table: 'notes', key: 'id' },
	{ table: 'topics', key: 'id' },
	{ table: 'writing_attempts', key: 'id' },
	{ table: 'conversations', key: 'id' },
	{ table: 'conversation_messages', key: 'id' },
	{ table: 'review_logs', key: 'id', appendOnly: true }
];

/** Add a row as it is, or replace the one with the same key. */
export async function upsertRow(
	tx: SqlRunner,
	{ table, key }: TableSpec,
	row: Record<string, unknown>
): Promise<void> {
	const cols = Object.keys(row);
	const updates = cols.filter((c) => c !== key).map((c) => `${c} = excluded.${c}`);
	await tx.run(
		`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
		 ON CONFLICT(${key}) DO UPDATE SET ${updates.join(', ')}`,
		cols.map((c) => row[c] as string | number | null)
	);
}
