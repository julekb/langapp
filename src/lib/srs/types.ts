/** Plain, serializable types for the scheduling module. Times are epoch ms. */

export const CardStateKind = { New: 0, Learning: 1, Review: 2, Relearning: 3 } as const;
export type CardStateKind = (typeof CardStateKind)[keyof typeof CardStateKind];

export const Rating = { Again: 1, Hard: 2, Good: 3, Easy: 4 } as const;
export type Rating = (typeof Rating)[keyof typeof Rating];
export const RATINGS: readonly Rating[] = [1, 2, 3, 4];

/** Scheduling state of one card. Matches the `card_state` columns (minus `card_id`, `updated_at`). */
export interface SrsCardState {
	due: number;
	stability: number;
	difficulty: number;
	elapsed_days: number;
	scheduled_days: number;
	learning_steps: number;
	reps: number;
	lapses: number;
	state: CardStateKind;
	/** Epoch ms of the last review, or null if never reviewed. */
	last_review: number | null;
}

/** Scheduling part of a `review_logs` row. The caller adds `id`, `card_id`, `duration_ms`, `device_id`. */
export interface SrsReviewLog {
	rating: Rating;
	/** State of the card before this review. */
	state: CardStateKind;
	due: number;
	stability: number;
	difficulty: number;
	elapsed_days: number;
	last_elapsed_days: number;
	scheduled_days: number;
	learning_steps: number;
	reviewed_at: number;
}

export interface ReviewResult {
	state: SrsCardState;
	log: SrsReviewLog;
}

export interface SchedulerOptions {
	/** Target retention, 0.80–0.97. Default 0.9. */
	retention?: number;
}

export interface IntervalPreview {
	rating: Rating;
	/** When the card would be due next. */
	due: number;
	/** Button label, e.g. "10 min", "4 days". */
	label: string;
}

export interface QueueSettings {
	/** Max new cards per day. Default 20. */
	newPerDay?: number;
}

export interface QueueCard {
	id: string;
	state: SrsCardState;
}

/** The part of a review log the queue needs. */
export interface TodayReview {
	cardId: string;
	/** State of the card before that review. */
	state: CardStateKind;
	reviewedAt: number;
}

export interface SessionQueue {
	learning: QueueCard[];
	review: QueueCard[];
	new: QueueCard[];
	/** learning, then review, then new. */
	all: QueueCard[];
}
