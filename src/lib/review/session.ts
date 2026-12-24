/**
 * Review session logic: today's queue (also counted by the Cards tab and Today) and grades. No UI code here.
 * Reads `newPerDay` and `retention` through `#lib/settings`.
 */
import {
	createRepos,
	type Card,
	type CardState,
	type Repos,
	type SqlRunner
} from '#lib/db/index.js';
import { readSettings, type AppSettings } from '#lib/settings/index.js';
import {
	buildQueue,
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

export interface ReviewItem {
	card: Card;
	state: SrsCardState;
}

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

/**
 * For Mixed: which of `count` cards ask for the word (true) instead of its meaning.
 * Each pair of cards gets one of both in random order, so a session is random but balanced.
 */
export function mixDirections(count: number, random: () => number = Math.random): boolean[] {
	const out: boolean[] = [];
	while (out.length < count) {
		const first = random() < 0.5;
		out.push(first, !first);
	}
	return out.slice(0, count);
}

/**
 * Today's queue: learning, then review, then new cards up to the daily limit.
 * A card without a state row is new.
 */
export async function todayQueue(db: SqlRunner, now: number): Promise<ReviewItem[]> {
	return todayQueueFrom(createRepos(db), now);
}

/** The same queue, for code that already has the stores. */
export async function todayQueueFrom(repos: Repos, now: number): Promise<ReviewItem[]> {
	const [cards, states, logs, config] = await Promise.all([
		repos.cards.list(),
		repos.cardState.listAll(),
		repos.reviewLogs.listBetween(startOfLocalDay(now), endOfLocalDay(now)),
		readSettings(repos)
	]);
	const byCard = new Map(states.map((s) => [s.card_id, s]));
	// Oldest first, so imported words are introduced in the order they were added.
	const ordered = [...cards].sort((a, b) => a.created_at - b.created_at);
	const queue = buildQueue(
		ordered.map((c) => {
			const s = byCard.get(c.id);
			return { id: c.id, state: s ? toSrs(s) : createInitialState(c.created_at) };
		}),
		now,
		logs.map((l) => ({
			cardId: l.card_id,
			state: l.state as CardStateKind,
			reviewedAt: l.reviewed_at
		})),
		{ newPerDay: config.newPerDay }
	);
	const cardById = new Map(cards.map((c) => [c.id, c]));
	return queue.all.map((q) => ({ card: cardById.get(q.id)!, state: q.state }));
}

/** The name the Review and Today screens use. */
export const loadSession = todayQueue;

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
		await repos.cardState.save({ card_id: item.card.id, ...result.state });
		await repos.reviewLogs.append({
			id: options.logId,
			card_id: item.card.id,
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
		await createRepos(tx).cardState.save({ card_id: item.card.id, ...item.state });
		await tx.run('DELETE FROM review_logs WHERE id = ?', [logId]);
	});
}

/** Earliest due time after `now` among live cards, or null when there is none. */
export async function nextDueAfter(db: SqlRunner, now: number): Promise<number | null> {
	const states = await createRepos(db).cardState.listAll();
	const future = states.filter((s) => s.due > now).map((s) => s.due);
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
