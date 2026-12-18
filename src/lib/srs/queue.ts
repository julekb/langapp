import {
	CardStateKind,
	type QueueCard,
	type QueueSettings,
	type SessionQueue,
	type TodayReview
} from './types';

export const DEFAULT_NEW_PER_DAY = 20;

/** Local midnight at the start of the day containing `now`. */
export function startOfLocalDay(now: number): number {
	const d = new Date(now);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Local midnight at the end of the day containing `now` (start of the next day). */
export function endOfLocalDay(now: number): number {
	const d = new Date(now);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** How many new cards were first reviewed today (local time). */
export function newCardsIntroducedToday(reviews: TodayReview[], now: number): number {
	const start = startOfLocalDay(now);
	const end = endOfLocalDay(now);
	const ids = new Set<string>();
	for (const r of reviews) {
		if (r.state === CardStateKind.New && r.reviewedAt >= start && r.reviewedAt < end) {
			ids.add(r.cardId);
		}
	}
	return ids.size;
}

/**
 * Build the session queue: due learning/relearning cards first, then due review cards
 * (each by due time), then new cards in the given order, up to the daily limit minus
 * the new cards already started today.
 */
export function buildQueue(
	cards: QueueCard[],
	now: number,
	reviewsToday: TodayReview[],
	settings: QueueSettings = {}
): SessionQueue {
	const limit = Math.max(0, settings.newPerDay ?? DEFAULT_NEW_PER_DAY);
	const newLeft = Math.max(0, limit - newCardsIntroducedToday(reviewsToday, now));

	const byDue = (a: QueueCard, b: QueueCard) => a.state.due - b.state.due;
	const learning = cards
		.filter(
			(c) =>
				(c.state.state === CardStateKind.Learning || c.state.state === CardStateKind.Relearning) &&
				c.state.due <= now
		)
		.sort(byDue);
	const review = cards
		.filter((c) => c.state.state === CardStateKind.Review && c.state.due <= now)
		.sort(byDue);
	const fresh = cards.filter((c) => c.state.state === CardStateKind.New).slice(0, newLeft);

	return { learning, review, new: fresh, all: [...learning, ...review, ...fresh] };
}
