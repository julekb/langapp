/**
 * Review session logic: today's queue (also counted by the Cards tab and Today) and grades. No UI code here.
 * Reads `newPerDay` and `retention` through `#lib/settings`.
 */
import {
	createRepos,
	type CardSide,
	type CardState,
	type Repos,
	type SqlRunner
} from '#lib/db/index.js';
import { readSettings, type AppSettings, type ReviewDirection } from '#lib/settings/index.js';
import {
	createInitialState,
	endOfLocalDay,
	previewIntervals,
	reviewCard,
	startOfLocalDay,
	type CardStateKind,
	type IntervalPreview,
	type Rating,
	type ReviewResult,
	type SrsCardState
} from '#lib/srs/index.js';
import { buildQueues, type ReviewItem, type ReviewQueues } from './queues.js';

export type { ReviewItem, ReviewQueues } from './queues.js';

function toSrs(s: CardState): SrsCardState {
	return {
		due: s.due,
		stability: s.stability,
		difficulty: s.difficulty,
		elapsed_days: s.elapsed_days,
		scheduled_days: s.scheduled_days,
		learning_steps: s.learning_steps,
		reps: s.reps,
		lapses: s.lapses,
		state: s.state as CardStateKind,
		last_review: s.last_review
	};
}

export async function loadConfig(db: SqlRunner): Promise<AppSettings> {
	return readSettings(createRepos(db));
}

/** Today's queue for each direction. A side without a state row is new. */
export async function loadQueues(
	repos: Repos,
	now: number,
	options: { aheadMs?: number } = {}
): Promise<ReviewQueues> {
	const [cards, states, logs, { newPerDay }] = await Promise.all([
		repos.cards.list(),
		repos.cardState.listAll(),
		repos.reviewLogs.listBetween(startOfLocalDay(now), endOfLocalDay(now)),
		readSettings(repos)
	]);
	// Oldest first, so imported words are introduced in the order they were added.
	const ordered = [...cards].sort((a, b) => a.created_at - b.created_at);
	const itemsOf = (side: CardSide): ReviewItem[] => {
		const byCard = new Map(states.filter((s) => s.side === side).map((s) => [s.card_id, s]));
		return ordered.map((card) => {
			const s = byCard.get(card.id);
			return { card, side, state: s ? toSrs(s) : createInitialState(card.created_at) };
		});
	};
	return buildQueues({
		items: [...itemsOf('front'), ...itemsOf('back')],
		reviews: logs.map((l) => ({
			cardId: l.card_id,
			side: l.side,
			state: l.state as CardStateKind,
			reviewedAt: l.reviewed_at
		})),
		now,
		newPerDay,
		aheadMs: options.aheadMs
	});
}

/**
 * Today's queue for the direction chosen in Review: learning, then review, then new cards up to the
 * daily limit.
 */
export async function todayQueue(db: SqlRunner, now: number): Promise<ReviewItem[]> {
	return todayQueueFrom(createRepos(db), now);
}

/** The same queue, for code that already has the stores. */
export async function todayQueueFrom(repos: Repos, now: number): Promise<ReviewItem[]> {
	const [queues, { reviewDirection }] = await Promise.all([
		loadQueues(repos, now),
		readSettings(repos)
	]);
	return queues[reviewDirection];
}

export function previewFor(item: ReviewItem, now: number, retention?: number): IntervalPreview[] {
	return previewIntervals(item.state, now, { retention });
}

/**
 * Grade one card. Saves the new card state and the review log in one transaction.
 * `db` must be a `Db` (or anything with `transaction`).
 */
export async function gradeItem(
	db: SqlRunner,
	item: ReviewItem,
	rating: Rating,
	now: number,
	durationMs: number,
	options: { retention?: number; deviceId?: string; logId?: string } = {}
): Promise<ReviewResult> {
	const result = reviewCard(item.state, rating, now, { retention: options.retention });
	await db.transaction(async (tx) => {
		const repos = createRepos(tx);
		const deviceId = options.deviceId ?? (await repos.meta.get('device_id')) ?? '';
		await repos.cardState.save({ card_id: item.card.id, side: item.side, ...result.state });
		await repos.reviewLogs.append({
			id: options.logId,
			card_id: item.card.id,
			side: item.side,
			...result.log,
			duration_ms: Math.max(0, Math.round(durationMs)),
			device_id: deviceId
		});
	});
	return result;
}

/**
 * Take back one grade: put back the state the card had before it (`item` as it was graded) and remove
 * its review log, in one transaction. The state gets a new `updated_at`, so it wins over the graded one
 * in a sync. A card that had no state row gets the state of a new card.
 */
export async function undoGrade(db: SqlRunner, item: ReviewItem, logId: string): Promise<void> {
	await db.transaction(async (tx) => {
		await createRepos(tx).cardState.save({
			card_id: item.card.id,
			side: item.side,
			...item.state
		});
		await tx.run('DELETE FROM review_logs WHERE id = ?', [logId]);
	});
}

/** Earliest due time after `now` in a direction, among live cards, or null when there is none. */
export async function nextDueAfter(
	db: SqlRunner,
	now: number,
	direction: ReviewDirection = 'front'
): Promise<number | null> {
	const states = await createRepos(db).cardState.listAll();
	const future = states
		.filter((s) => (direction === 'mixed' || s.side === direction) && s.due > now)
		.map((s) => s.due);
	return future.length ? Math.min(...future) : null;
}

/** "in 10 min", "tomorrow", "in 3 days" for the end screen. */
export function describeNextDue(due: number | null, now: number): string {
	if (due === null) return 'No cards are scheduled.';
	const ms = due - now;
	const min = Math.max(1, Math.round(ms / 60_000));
	if (min < 60) return `Next card in ${min} min.`;
	if (due < endOfLocalDay(now)) return `Next card in ${Math.round(min / 60)} h.`;
	const days = Math.round((startOfLocalDay(due) - startOfLocalDay(now)) / 86_400_000);
	if (days <= 1) return 'Next card tomorrow.';
	return `Next card in ${days} days.`;
}
