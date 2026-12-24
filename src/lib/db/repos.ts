import type { SqlRunner } from './db';
import type {
	Card,
	CardInput,
	CardListOptions,
	CardPatch,
	CardSide,
	CardState,
	CardStateInput,
	Note,
	NoteInput,
	NotePatch,
	ReviewLog,
	ReviewLogInput,
	SettingRow,
	Topic,
	TopicInput,
	TopicPatch,
	WritingAttempt,
	WritingAttemptInput,
	Conversation,
	ConversationInput,
	ConversationMessage,
	ConversationMessageInput,
	ConversationWithMessages
} from './types';

export interface RepoOptions {
	/** Clock, overridable in tests. */
	now?: () => number;
	/** This device's id, stamped on review logs. */
	deviceId?: () => Promise<string>;
}

type CardRow = Omit<Card, 'tags'> & { tags: string };

function toCard(row: CardRow): Card {
	return { ...row, tags: JSON.parse(row.tags) as string[] };
}

type TopicRow = Omit<Topic, 'examples'> & { examples: string };
type AttemptRow = Omit<WritingAttempt, 'feedback'> & { feedback: string };

const toTopic = (row: TopicRow): Topic => ({
	...row,
	examples: JSON.parse(row.examples) as string[]
});
const toAttempt = (row: AttemptRow): WritingAttempt => ({
	...row,
	feedback: JSON.parse(row.feedback)
});

type ConversationRow = Omit<Conversation, 'summary'> & { summary: string | null };
const toConversation = (row: ConversationRow): Conversation => ({
	...row,
	summary: row.summary === null ? null : JSON.parse(row.summary)
});

function escapeLike(s: string): string {
	return s.replace(/[\\%_]/g, (c) => '\\' + c);
}

const CARD_STATE_COLS = [
	'due',
	'stability',
	'difficulty',
	'elapsed_days',
	'scheduled_days',
	'learning_steps',
	'reps',
	'lapses',
	'state',
	'last_review'
] as const;

/** Typed repositories over one database. UI code uses these, never SQL. */
export function createRepos(db: SqlRunner, options: RepoOptions = {}) {
	const now = options.now ?? Date.now;
	const getDeviceId = options.deviceId ?? (async () => (await meta.get('device_id')) ?? '');

	const cards = {
		async create(input: CardInput, id: string = crypto.randomUUID()): Promise<Card> {
			const t = now();
			const card: Card = {
				id,
				front: input.front,
				back: input.back,
				part_of_speech: input.part_of_speech ?? '',
				pronunciation: input.pronunciation ?? '',
				example: input.example ?? '',
				source: input.source ?? '',
				note_id: input.note_id ?? null,
				tags: input.tags ?? [],
				created_at: t,
				updated_at: t,
				deleted_at: null
			};
			await db.run(
				`INSERT INTO cards (id, front, back, part_of_speech, pronunciation, example, source, note_id, tags, created_at, updated_at, deleted_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
				[
					card.id,
					card.front,
					card.back,
					card.part_of_speech,
					card.pronunciation,
					card.example,
					card.source,
					card.note_id,
					JSON.stringify(card.tags),
					t,
					t
				]
			);
			return card;
		},

		/** Returns the updated card, or null when it does not exist or is deleted. */
		async update(id: string, patch: CardPatch): Promise<Card | null> {
			const current = await cards.get(id);
			if (!current) return null;
			const next: Card = { ...current, ...stripUndefined(patch), updated_at: now() };
			await db.run(
				`UPDATE cards SET front = ?, back = ?, part_of_speech = ?, pronunciation = ?, example = ?, source = ?, note_id = ?, tags = ?, updated_at = ?
				 WHERE id = ? AND deleted_at IS NULL`,
				[
					next.front,
					next.back,
					next.part_of_speech,
					next.pronunciation,
					next.example,
					next.source,
					next.note_id,
					JSON.stringify(next.tags),
					next.updated_at,
					id
				]
			);
			return next;
		},

		/** Soft delete. Returns false when there was nothing to delete. */
		async softDelete(id: string): Promise<boolean> {
			const t = now();
			const changed = await db.run(
				'UPDATE cards SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
				[t, t, id]
			);
			return changed > 0;
		},

		/** Undo a soft delete (for the undo toast). */
		async restore(id: string): Promise<boolean> {
			const changed = await db.run(
				'UPDATE cards SET deleted_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NOT NULL',
				[now(), id]
			);
			return changed > 0;
		},

		/** A live (not deleted) card, or null. */
		async get(id: string): Promise<Card | null> {
			const rows = await db.all<CardRow>(
				'SELECT * FROM cards WHERE id = ? AND deleted_at IS NULL',
				[id]
			);
			return rows.length ? toCard(rows[0]) : null;
		},

		/** Live cards, newest first. */
		async list(opts: CardListOptions = {}): Promise<Card[]> {
			const where = ['deleted_at IS NULL'];
			const params: (string | number)[] = [];
			const search = opts.search?.trim();
			if (search) {
				const like = `%${escapeLike(search)}%`;
				where.push(
					"(front LIKE ? ESCAPE '\\' OR back LIKE ? ESCAPE '\\' OR example LIKE ? ESCAPE '\\')"
				);
				params.push(like, like, like);
			}
			if (opts.tag) {
				where.push('EXISTS (SELECT 1 FROM json_each(cards.tags) WHERE value = ?)');
				params.push(opts.tag);
			}
			let sql = `SELECT * FROM cards WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id`;
			if (opts.limit !== undefined) {
				sql += ' LIMIT ? OFFSET ?';
				params.push(opts.limit, opts.offset ?? 0);
			}
			return (await db.all<CardRow>(sql, params)).map(toCard);
		},

		/** Live cards that came from a note, newest first. */
		async listByNote(noteId: string): Promise<Card[]> {
			const rows = await db.all<CardRow>(
				'SELECT * FROM cards WHERE note_id = ? AND deleted_at IS NULL ORDER BY created_at DESC, id',
				[noteId]
			);
			return rows.map(toCard);
		},

		async count(): Promise<number> {
			const rows = await db.all<{ n: number }>(
				'SELECT count(*) AS n FROM cards WHERE deleted_at IS NULL'
			);
			return rows[0].n;
		},

		/** All distinct tags on live cards, sorted. */
		async tags(): Promise<string[]> {
			const rows = await db.all<{ tag: string }>(
				`SELECT DISTINCT j.value AS tag FROM cards, json_each(cards.tags) j
				 WHERE cards.deleted_at IS NULL ORDER BY tag`
			);
			return rows.map((r) => r.tag);
		}
	};

	/**
	 * Schedules: up to two rows per card, one for asking each side ('front' is the word, 'back' the
	 * meaning). A side without a row is new.
	 */
	const cardState = {
		async get(cardId: string, side: CardSide): Promise<CardState | null> {
			const rows = await db.all<CardState>(
				'SELECT * FROM card_state WHERE card_id = ? AND side = ?',
				[cardId, side]
			);
			return rows[0] ?? null;
		},

		/** Insert or replace the state of one side of a card. */
		async save(input: CardStateInput): Promise<CardState> {
			const updated_at = now();
			await db.run(
				`INSERT INTO card_state (card_id, side, ${CARD_STATE_COLS.join(', ')}, updated_at)
				 VALUES (?, ?, ${CARD_STATE_COLS.map(() => '?').join(', ')}, ?)
				 ON CONFLICT(card_id, side) DO UPDATE SET
				 ${[...CARD_STATE_COLS, 'updated_at'].map((c) => `${c} = excluded.${c}`).join(', ')}`,
				[input.card_id, input.side, ...CARD_STATE_COLS.map((c) => input[c]), updated_at]
			);
			return { ...input, updated_at };
		},

		/**
		 * States of one side of live cards due at or before `before`, oldest due first.
		 * Cards with state 0 (New) are included; filter on `state` as needed.
		 */
		async listDue(before: number, side: CardSide): Promise<CardState[]> {
			return db.all<CardState>(
				`SELECT s.* FROM card_state s JOIN cards c ON c.id = s.card_id
				 WHERE c.deleted_at IS NULL AND s.side = ? AND s.due <= ? ORDER BY s.due, s.card_id`,
				[side, before]
			);
		},

		/** States of all live cards, both sides. */
		async listAll(): Promise<CardState[]> {
			return db.all<CardState>(
				`SELECT s.* FROM card_state s JOIN cards c ON c.id = s.card_id
				 WHERE c.deleted_at IS NULL ORDER BY s.due, s.card_id, s.side`
			);
		}
	};

	const reviewLogs = {
		/** Append a log. Logs are never updated. */
		async append(input: ReviewLogInput): Promise<ReviewLog> {
			const log: ReviewLog = {
				...input,
				id: input.id ?? crypto.randomUUID(),
				device_id: input.device_id ?? (await getDeviceId()),
				side: input.side ?? 'front'
			};
			await db.run(
				`INSERT INTO review_logs (id, card_id, rating, state, due, stability, difficulty, elapsed_days, last_elapsed_days, scheduled_days, learning_steps, reviewed_at, duration_ms, device_id, side)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				[
					log.id,
					log.card_id,
					log.rating,
					log.state,
					log.due,
					log.stability,
					log.difficulty,
					log.elapsed_days,
					log.last_elapsed_days,
					log.scheduled_days,
					log.learning_steps,
					log.reviewed_at,
					log.duration_ms,
					log.device_id,
					log.side
				]
			);
			return log;
		},

		/** Logs of one card, oldest first. */
		async listByCard(cardId: string): Promise<ReviewLog[]> {
			return db.all<ReviewLog>(
				'SELECT * FROM review_logs WHERE card_id = ? ORDER BY reviewed_at, id',
				[cardId]
			);
		},

		/** Logs with `reviewed_at` in [from, to), oldest first. For "reviews done today". */
		async listBetween(from: number, to: number): Promise<ReviewLog[]> {
			return db.all<ReviewLog>(
				'SELECT * FROM review_logs WHERE reviewed_at >= ? AND reviewed_at < ? ORDER BY reviewed_at, id',
				[from, to]
			);
		}
	};

	const settings = {
		/** The stored JSON value, or `fallback` when the key is not set. */
		async get<T = unknown>(key: string, fallback?: T): Promise<T | undefined> {
			const rows = await db.all<{ value: string }>('SELECT value FROM settings WHERE key = ?', [
				key
			]);
			return rows.length ? (JSON.parse(rows[0].value) as T) : fallback;
		},

		async set(key: string, value: unknown): Promise<void> {
			await db.run(
				`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
				 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
				[key, JSON.stringify(value), now()]
			);
		},

		async list(): Promise<SettingRow[]> {
			const rows = await db.all<{ key: string; value: string; updated_at: number }>(
				'SELECT * FROM settings ORDER BY key'
			);
			return rows.map((r) => ({ ...r, value: JSON.parse(r.value) }));
		}
	};

	/** Device-local values that are never synced. */
	const meta = {
		async get(key: string): Promise<string | null> {
			const rows = await db.all<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [
				key
			]);
			return rows.length ? rows[0].value : null;
		},

		async set(key: string, value: string): Promise<void> {
			await db.run(
				`INSERT INTO local_meta (key, value) VALUES (?, ?)
				 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
				[key, value]
			);
		},

		/** Removes the key. Missing keys are ignored. */
		async delete(key: string): Promise<void> {
			await db.run('DELETE FROM local_meta WHERE key = ?', [key]);
		}
	};

	const notes = {
		async create(input: NoteInput, id: string = crypto.randomUUID()): Promise<Note> {
			const t = now();
			const note: Note = {
				id,
				title: input.title,
				source: input.source ?? 'paste',
				text: input.text,
				created_at: t,
				updated_at: t,
				deleted_at: null
			};
			await db.run(
				`INSERT INTO notes (id, title, source, text, created_at, updated_at, deleted_at)
				 VALUES (?, ?, ?, ?, ?, ?, NULL)`,
				[note.id, note.title, note.source, note.text, t, t]
			);
			return note;
		},

		/** Returns the updated note, or null when it does not exist or is deleted. */
		async update(id: string, patch: NotePatch): Promise<Note | null> {
			const current = await notes.get(id);
			if (!current) return null;
			const next: Note = { ...current, ...stripUndefined(patch), updated_at: now() };
			await db.run(
				`UPDATE notes SET title = ?, source = ?, text = ?, updated_at = ?
				 WHERE id = ? AND deleted_at IS NULL`,
				[next.title, next.source, next.text, next.updated_at, id]
			);
			return next;
		},

		/** Soft delete. Returns false when there was nothing to delete. */
		async softDelete(id: string): Promise<boolean> {
			const t = now();
			const changed = await db.run(
				'UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
				[t, t, id]
			);
			return changed > 0;
		},

		async get(id: string): Promise<Note | null> {
			const rows = await db.all<Note>('SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL', [
				id
			]);
			return rows[0] ?? null;
		},

		/** Live notes, newest first. */
		async list(): Promise<Note[]> {
			return db.all<Note>(
				'SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY created_at DESC, id'
			);
		},

		/** The newest live note, or null. */
		async latest(): Promise<Note | null> {
			const rows = await db.all<Note>(
				'SELECT * FROM notes WHERE deleted_at IS NULL ORDER BY created_at DESC, id LIMIT 1'
			);
			return rows[0] ?? null;
		}
	};

	const topics = {
		/** Insert several topics in one transaction. Returns them in input order. */
		async createMany(inputs: TopicInput[]): Promise<Topic[]> {
			const t = now();
			const created: Topic[] = inputs.map((input) => ({
				id: crypto.randomUUID(),
				name: input.name,
				summary: input.summary ?? '',
				examples: input.examples ?? [],
				note_id: input.note_id ?? null,
				created_at: t,
				updated_at: t,
				deleted_at: null
			}));
			await db.transaction(async (tx) => {
				for (const tp of created) {
					await tx.run(
						`INSERT INTO topics (id, name, summary, examples, note_id, created_at, updated_at, deleted_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
						[tp.id, tp.name, tp.summary, JSON.stringify(tp.examples), tp.note_id, t, t]
					);
				}
			});
			return created;
		},

		/** Returns the updated topic, or null when it does not exist or is deleted. */
		async update(id: string, patch: TopicPatch): Promise<Topic | null> {
			const rows = await db.all<TopicRow>(
				'SELECT * FROM topics WHERE id = ? AND deleted_at IS NULL',
				[id]
			);
			if (!rows.length) return null;
			const next: Topic = { ...toTopic(rows[0]), ...stripUndefined(patch), updated_at: now() };
			await db.run(
				`UPDATE topics SET name = ?, summary = ?, examples = ?, note_id = ?, updated_at = ?
				 WHERE id = ? AND deleted_at IS NULL`,
				[next.name, next.summary, JSON.stringify(next.examples), next.note_id, next.updated_at, id]
			);
			return next;
		},

		async softDelete(id: string): Promise<boolean> {
			const t = now();
			const changed = await db.run(
				'UPDATE topics SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
				[t, t, id]
			);
			return changed > 0;
		},

		/** Live topics, newest first. */
		async list(): Promise<Topic[]> {
			return (
				await db.all<TopicRow>(
					'SELECT * FROM topics WHERE deleted_at IS NULL ORDER BY created_at DESC, name, id'
				)
			).map(toTopic);
		},

		/** Live topics of one note, in the order they were created. */
		async listByNote(noteId: string): Promise<Topic[]> {
			return (
				await db.all<TopicRow>(
					'SELECT * FROM topics WHERE note_id = ? AND deleted_at IS NULL ORDER BY created_at, rowid',
					[noteId]
				)
			).map(toTopic);
		}
	};

	const writingAttempts = {
		async create(
			input: WritingAttemptInput,
			id: string = crypto.randomUUID()
		): Promise<WritingAttempt> {
			const t = now();
			const attempt: WritingAttempt = {
				id,
				kind: input.kind,
				prompt: input.prompt,
				answer: input.answer,
				feedback: input.feedback ?? null,
				created_at: t,
				updated_at: t,
				deleted_at: null
			};
			await db.run(
				`INSERT INTO writing_attempts (id, kind, prompt, answer, feedback, created_at, updated_at, deleted_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
				[id, attempt.kind, attempt.prompt, attempt.answer, JSON.stringify(attempt.feedback), t, t]
			);
			return attempt;
		},

		/** Live attempts, newest first (default limit 20). */
		async list(limit = 20): Promise<WritingAttempt[]> {
			return (
				await db.all<AttemptRow>(
					'SELECT * FROM writing_attempts WHERE deleted_at IS NULL ORDER BY created_at DESC, id LIMIT ?',
					[limit]
				)
			).map(toAttempt);
		},

		/** Soft delete. Returns false when there was nothing to delete. */
		async softDelete(id: string): Promise<boolean> {
			const t = now();
			const changed = await db.run(
				'UPDATE writing_attempts SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
				[t, t, id]
			);
			return changed > 0;
		},

		async get(id: string): Promise<WritingAttempt | null> {
			const rows = await db.all<AttemptRow>(
				'SELECT * FROM writing_attempts WHERE id = ? AND deleted_at IS NULL',
				[id]
			);
			return rows.length ? toAttempt(rows[0]) : null;
		}
	};

	const conversations = {
		async create(
			input: ConversationInput,
			id: string = crypto.randomUUID()
		): Promise<Conversation> {
			const t = now();
			const c: Conversation = {
				id,
				topic_kind: input.topic_kind,
				topic_ref: input.topic_ref ?? null,
				title: input.title ?? '',
				summary: null,
				created_at: t,
				updated_at: t,
				deleted_at: null
			};
			await db.run(
				`INSERT INTO conversations (id, topic_kind, topic_ref, title, summary, created_at, updated_at, deleted_at)
				 VALUES (?, ?, ?, ?, NULL, ?, ?, NULL)`,
				[id, c.topic_kind, c.topic_ref, c.title, t, t]
			);
			return c;
		},

		/** A live conversation with its live messages, oldest first. */
		async get(id: string): Promise<ConversationWithMessages | null> {
			const rows = await db.all<ConversationRow>(
				'SELECT * FROM conversations WHERE id = ? AND deleted_at IS NULL',
				[id]
			);
			if (!rows.length) return null;
			return { ...toConversation(rows[0]), messages: await conversations.messages(id) };
		},

		async messages(id: string): Promise<ConversationMessage[]> {
			return db.all<ConversationMessage>(
				`SELECT * FROM conversation_messages WHERE conversation_id = ? AND deleted_at IS NULL
				 ORDER BY created_at, rowid`,
				[id]
			);
		},

		/** Live conversations, newest first. */
		async list(): Promise<Conversation[]> {
			return (
				await db.all<ConversationRow>(
					'SELECT * FROM conversations WHERE deleted_at IS NULL ORDER BY created_at DESC, id'
				)
			).map(toConversation);
		},

		async rename(id: string, title: string): Promise<void> {
			await db.run(
				'UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
				[title, now(), id]
			);
		},

		/** Stores the summary JSON. */
		async finish(id: string, summary: unknown): Promise<void> {
			await db.run(
				'UPDATE conversations SET summary = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
				[JSON.stringify(summary), now(), id]
			);
		},

		/** Soft-deletes the conversation and its messages. */
		async softDelete(id: string): Promise<void> {
			const t = now();
			await db.transaction(async (tx) => {
				await tx.run(
					'UPDATE conversations SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL',
					[t, t, id]
				);
				await tx.run(
					'UPDATE conversation_messages SET deleted_at = ?, updated_at = ? WHERE conversation_id = ? AND deleted_at IS NULL',
					[t, t, id]
				);
			});
		},

		async appendMessage(
			conversationId: string,
			input: ConversationMessageInput,
			id: string = crypto.randomUUID()
		): Promise<ConversationMessage> {
			const t = now();
			const m: ConversationMessage = {
				id,
				conversation_id: conversationId,
				role: input.role,
				content: input.content,
				via: input.via ?? 'text',
				created_at: t,
				updated_at: t,
				deleted_at: null
			};
			await db.transaction(async (tx) => {
				await tx.run(
					`INSERT INTO conversation_messages (id, conversation_id, role, content, via, created_at, updated_at, deleted_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
					[id, conversationId, m.role, m.content, m.via, t, t]
				);
				await tx.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [t, conversationId]);
			});
			return m;
		}
	};

	return {
		cards,
		cardState,
		reviewLogs,
		settings,
		meta,
		notes,
		topics,
		writingAttempts,
		conversations
	};
}

export type Repos = ReturnType<typeof createRepos>;

function stripUndefined<T extends object>(o: T): Partial<T> {
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
