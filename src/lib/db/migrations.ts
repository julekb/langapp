import type { SqlRunner } from './db';

/**
 * Numbered migrations. Never edit an applied one: append a new entry.
 * Index 0 is schema version 1.
 */
export const MIGRATIONS: string[] = [
	`
CREATE TABLE cards (
	id TEXT PRIMARY KEY,
	front TEXT NOT NULL,
	back TEXT NOT NULL,
	part_of_speech TEXT NOT NULL DEFAULT '',
	pronunciation TEXT NOT NULL DEFAULT '',
	example TEXT NOT NULL DEFAULT '',
	source TEXT NOT NULL DEFAULT '',
	tags TEXT NOT NULL DEFAULT '[]',
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX cards_updated_at ON cards(updated_at);

CREATE TABLE card_state (
	card_id TEXT PRIMARY KEY,
	due INTEGER NOT NULL,
	stability REAL NOT NULL,
	difficulty REAL NOT NULL,
	elapsed_days INTEGER NOT NULL,
	scheduled_days INTEGER NOT NULL,
	learning_steps INTEGER NOT NULL,
	reps INTEGER NOT NULL,
	lapses INTEGER NOT NULL,
	state INTEGER NOT NULL,
	last_review INTEGER,
	updated_at INTEGER NOT NULL
);
CREATE INDEX card_state_due ON card_state(due);

CREATE TABLE review_logs (
	id TEXT PRIMARY KEY,
	card_id TEXT NOT NULL,
	rating INTEGER NOT NULL,
	state INTEGER NOT NULL,
	due INTEGER NOT NULL,
	stability REAL NOT NULL,
	difficulty REAL NOT NULL,
	elapsed_days INTEGER NOT NULL,
	last_elapsed_days INTEGER NOT NULL,
	scheduled_days INTEGER NOT NULL,
	learning_steps INTEGER NOT NULL,
	reviewed_at INTEGER NOT NULL,
	duration_ms INTEGER NOT NULL DEFAULT 0,
	device_id TEXT NOT NULL
);
CREATE INDEX review_logs_card ON review_logs(card_id, reviewed_at);
CREATE INDEX review_logs_reviewed_at ON review_logs(reviewed_at);

CREATE TABLE settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL,
	updated_at INTEGER NOT NULL
);
`,
	// Version 2: notes, topics and writing attempts.
	`
CREATE TABLE notes (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	source TEXT NOT NULL DEFAULT 'paste',
	text TEXT NOT NULL,
	class_date INTEGER,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX notes_updated_at ON notes(updated_at);

CREATE TABLE topics (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	summary TEXT NOT NULL DEFAULT '',
	examples TEXT NOT NULL DEFAULT '[]',
	note_id TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX topics_updated_at ON topics(updated_at);
CREATE INDEX topics_note ON topics(note_id);

CREATE TABLE writing_attempts (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL,
	prompt TEXT NOT NULL,
	answer TEXT NOT NULL,
	feedback TEXT NOT NULL DEFAULT 'null',
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX writing_attempts_updated_at ON writing_attempts(updated_at);
`,
	// Version 3: conversations and their messages.
	`
CREATE TABLE conversations (
	id TEXT PRIMARY KEY,
	topic_kind TEXT NOT NULL,
	topic_ref TEXT,
	title TEXT NOT NULL DEFAULT '',
	summary TEXT,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX conversations_updated_at ON conversations(updated_at);

CREATE TABLE conversation_messages (
	id TEXT PRIMARY KEY,
	conversation_id TEXT NOT NULL,
	role TEXT NOT NULL,
	content TEXT NOT NULL,
	via TEXT NOT NULL DEFAULT 'text',
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL,
	deleted_at INTEGER
);
CREATE INDEX conversation_messages_updated_at ON conversation_messages(updated_at);
CREATE INDEX conversation_messages_conversation ON conversation_messages(conversation_id);
`,
	// Version 4: a second schedule per card, for asking the meaning and recalling the word. The
	// existing `card_state` and logs stay as the schedule for asking the word ('front').
	`
CREATE TABLE card_state_back (
	card_id TEXT PRIMARY KEY,
	due INTEGER NOT NULL,
	stability REAL NOT NULL,
	difficulty REAL NOT NULL,
	elapsed_days INTEGER NOT NULL,
	scheduled_days INTEGER NOT NULL,
	learning_steps INTEGER NOT NULL,
	reps INTEGER NOT NULL,
	lapses INTEGER NOT NULL,
	state INTEGER NOT NULL,
	last_review INTEGER,
	updated_at INTEGER NOT NULL
);
CREATE INDEX card_state_back_due ON card_state_back(due);

ALTER TABLE review_logs ADD COLUMN side TEXT NOT NULL DEFAULT 'front';
`,
	// Version 5: one schedule table with a `side`, cards linked to their note by id, no class date.
	// Every device upgrades on its own, so the links must come out the same everywhere, and
	// `updated_at` stays as it is: an upgrade must not win over an edit made on another device.
	`
ALTER TABLE card_state RENAME TO card_state_front;
DROP INDEX card_state_due;
CREATE TABLE card_state (
	card_id TEXT NOT NULL,
	side TEXT NOT NULL,
	due INTEGER NOT NULL,
	stability REAL NOT NULL,
	difficulty REAL NOT NULL,
	elapsed_days INTEGER NOT NULL,
	scheduled_days INTEGER NOT NULL,
	learning_steps INTEGER NOT NULL,
	reps INTEGER NOT NULL,
	lapses INTEGER NOT NULL,
	state INTEGER NOT NULL,
	last_review INTEGER,
	updated_at INTEGER NOT NULL,
	PRIMARY KEY (card_id, side)
);
INSERT INTO card_state
	SELECT card_id, 'front', due, stability, difficulty, elapsed_days, scheduled_days,
		learning_steps, reps, lapses, state, last_review, updated_at FROM card_state_front
	UNION ALL
	SELECT card_id, 'back', due, stability, difficulty, elapsed_days, scheduled_days,
		learning_steps, reps, lapses, state, last_review, updated_at FROM card_state_back;
DROP TABLE card_state_front;
DROP TABLE card_state_back;
CREATE INDEX card_state_due ON card_state(side, due);

ALTER TABLE cards ADD COLUMN note_id TEXT;
CREATE INDEX cards_note ON cards(note_id);
-- Until now a card named its note by title or class date in \`source\`. The class date is local
-- midnight; 12 hours later it is that day in UTC too, whatever the time zone of this device.
-- When several notes match, the one saved closest to the card is the one it came with.
UPDATE cards SET note_id = (
	SELECT n.id FROM notes n
	WHERE n.title = cards.source
		OR date((n.class_date + 43200000) / 1000, 'unixepoch') = cards.source
	ORDER BY n.deleted_at IS NOT NULL, abs(n.created_at - cards.created_at), n.id
	LIMIT 1
)
WHERE source <> '' AND EXISTS (SELECT 1 FROM json_each(cards.tags) WHERE value = 'notes');

ALTER TABLE notes DROP COLUMN class_date;
`
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/**
 * Bring a database up to SCHEMA_VERSION. `local_meta` is created first so the
 * current version can be read; it is never synced. Safe to call repeatedly.
 * Returns the version the database had before.
 */
export async function migrate(db: SqlRunner): Promise<number> {
	await db.run('CREATE TABLE IF NOT EXISTS local_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
	const rows = await db.all<{ value: string }>(
		"SELECT value FROM local_meta WHERE key = 'schema_version'"
	);
	const current = rows.length ? Number(rows[0].value) : 0;
	const target = MIGRATIONS.length;
	if (current > target) {
		throw new Error(
			`Database schema ${current} is newer than this app supports (${target}). Update the app.`
		);
	}
	for (let v = current; v < target; v++) {
		await db.transaction(async (tx) => {
			await tx.exec(MIGRATIONS[v]);
			await tx.run(
				"INSERT INTO local_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
				[String(v + 1)]
			);
		});
	}
	return current;
}
