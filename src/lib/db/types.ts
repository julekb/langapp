/** Plain row types for the local database. Times are epoch milliseconds. */

export type SqlValue = string | number | null;
export type SqlParams = SqlValue[];

export interface Card {
	id: string;
	front: string;
	back: string;
	part_of_speech: string;
	pronunciation: string;
	example: string;
	source: string;
	/** The imported note this card came from, or null. */
	note_id: string | null;
	tags: string[];
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}

export type CardInput = Pick<Card, 'front' | 'back'> &
	Partial<
		Pick<Card, 'part_of_speech' | 'pronunciation' | 'example' | 'source' | 'note_id' | 'tags'>
	>;

export type CardPatch = Partial<CardInput>;

export interface CardListOptions {
	/** Case-insensitive substring match on front, back and example. */
	search?: string;
	/** Exact tag match. */
	tag?: string;
	limit?: number;
	offset?: number;
}

/** The side of a card that is asked. Each side has its own schedule. */
export type CardSide = 'front' | 'back';

/**
 * Scheduling state of one side of a card. Field names follow ts-fsrs v5 `Card`, but
 * dates are epoch ms (`due`, `last_review`) so that T3 maps `Date` <-> number.
 */
export interface CardState {
	card_id: string;
	side: CardSide;
	due: number;
	stability: number;
	difficulty: number;
	elapsed_days: number;
	scheduled_days: number;
	learning_steps: number;
	reps: number;
	lapses: number;
	/** ts-fsrs State enum: 0 New, 1 Learning, 2 Review, 3 Relearning. */
	state: number;
	last_review: number | null;
	updated_at: number;
}

export type CardStateInput = Omit<CardState, 'updated_at'>;

/** Append-only. Field names follow ts-fsrs v5 `ReviewLog`; `review` is `reviewed_at`. */
export interface ReviewLog {
	id: string;
	card_id: string;
	/** 1 Again, 2 Hard, 3 Good, 4 Easy. */
	rating: number;
	state: number;
	due: number;
	stability: number;
	difficulty: number;
	elapsed_days: number;
	last_elapsed_days: number;
	scheduled_days: number;
	learning_steps: number;
	reviewed_at: number;
	duration_ms: number;
	device_id: string;
	side: CardSide;
}

/** `id`, `device_id` and `side` ('front') are filled in when missing. */
export type ReviewLogInput = Omit<ReviewLog, 'id' | 'device_id' | 'side'> &
	Partial<Pick<ReviewLog, 'id' | 'device_id' | 'side'>>;

export interface Note {
	id: string;
	title: string;
	/** 'paste' or a Google Doc URL. */
	source: string;
	text: string;
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}

export type NoteInput = Pick<Note, 'title' | 'text'> & Partial<Pick<Note, 'source'>>;

export type NotePatch = Partial<NoteInput>;

export interface Topic {
	id: string;
	name: string;
	summary: string;
	examples: string[];
	note_id: string | null;
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}

export type TopicInput = Pick<Topic, 'name'> &
	Partial<Pick<Topic, 'summary' | 'examples' | 'note_id'>>;

export type TopicPatch = Partial<TopicInput>;

/** `kind`: free writing, fill the gap, transform or fix the error. */
export interface WritingAttempt {
	id: string;
	kind: string;
	prompt: string;
	answer: string;
	/** The correction returned by the AI; null when none was stored. */
	feedback: unknown;
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}

export type WritingAttemptInput = Pick<WritingAttempt, 'kind' | 'prompt' | 'answer'> &
	Partial<Pick<WritingAttempt, 'feedback'>>;

export type ConversationTopicKind = 'vocab' | 'grammar' | 'last_class' | 'checkin' | 'custom';

export interface Conversation {
	id: string;
	topic_kind: ConversationTopicKind;
	/** Topic id, note id or custom text; null when the kind needs none. */
	topic_ref: string | null;
	title: string;
	/** Summary JSON set by finish; null until then. */
	summary: unknown;
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}

export type ConversationInput = Pick<Conversation, 'topic_kind'> &
	Partial<Pick<Conversation, 'topic_ref' | 'title'>>;

export interface ConversationMessage {
	id: string;
	conversation_id: string;
	role: 'user' | 'assistant';
	content: string;
	via: 'text' | 'voice';
	created_at: number;
	updated_at: number;
	deleted_at: number | null;
}

export type ConversationMessageInput = Pick<ConversationMessage, 'role' | 'content'> &
	Partial<Pick<ConversationMessage, 'via'>>;

export type ConversationWithMessages = Conversation & { messages: ConversationMessage[] };

export interface SettingRow {
	key: string;
	value: unknown;
	updated_at: number;
}

/** 'opfs': the main file. 'idb': running from the IndexedDB copy. 'memory': nothing persists. */
export type StorageMode = 'opfs' | 'idb' | 'memory';
