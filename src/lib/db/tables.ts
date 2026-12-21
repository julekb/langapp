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
	{ table: 'settings', key: 'key' },
	{ table: 'notes', key: 'id' },
	{ table: 'topics', key: 'id' },
	{ table: 'writing_attempts', key: 'id' },
	{ table: 'conversations', key: 'id' },
	{ table: 'conversation_messages', key: 'id' },
	{ table: 'review_logs', key: 'id', appendOnly: true }
];
