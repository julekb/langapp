/**
 * Today's queues for the three review directions. Each side of a card has its own schedule, because
 * knowing a word when you see it does not mean you can recall it. Pure functions, no database.
 */
import type { Card, CardSide } from '#lib/db/index.js';
import type { ReviewDirection } from '#lib/settings/index.js';
import {
	CardStateKind,
	DEFAULT_NEW_PER_DAY,
	endOfLocalDay,
	startOfLocalDay,
	type SrsCardState
} from '#lib/srs/index.js';

export interface ReviewItem {
	card: Card;
	/** The side that is asked. */
	side: CardSide;
	state: SrsCardState;
}

export type ReviewQueues = Record<ReviewDirection, ReviewItem[]>;

export interface QueuesInput {
	/** Both sides of every card, in the order new cards are introduced. */
	items: ReviewItem[];
	/** Today's reviews. */
	reviews: { cardId: string; side: CardSide; state: CardStateKind; reviewedAt: number }[];
	now: number;
	/** New words per day, both directions together. */
	newPerDay?: number;
	/** Also take cards being learned that come due within this time, at the end of the queue. */
	aheadMs?: number;
}

const isLearning = ({ state }: ReviewItem) =>
	state.state === CardStateKind.Learning || state.state === CardStateKind.Relearning;

/** The queue in a random order. Cards that are not due yet stay at the end, soonest first. */
export function shuffleQueue(
	queue: ReviewItem[],
	now: number,
	random: () => number = Math.random
): ReviewItem[] {
	const due = queue.filter((i) => i.state.due <= now);
	for (let i = due.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[due[i], due[j]] = [due[j], due[i]];
	}
	return [...due, ...queue.filter((i) => i.state.due > now)];
}

/**
 * New cards are picked in the order of `items`. The daily limit counts words: a word started today
 * takes one place, and its other direction is free.
 */
export function buildQueues(input: QueuesInput): ReviewQueues {
	const { items, now, aheadMs = 0 } = input;
	const start = startOfLocalDay(now);
	const end = endOfLocalDay(now);
	const startedToday = new Set(
		input.reviews
			.filter((r) => r.state === CardStateKind.New && r.reviewedAt >= start && r.reviewedAt < end)
			.map((r) => r.cardId)
	);
	const newLeft = Math.max(0, (input.newPerDay ?? DEFAULT_NEW_PER_DAY) - startedToday.size);

	function plan(from: ReviewItem[]): ReviewItem[] {
		const byDue = (a: ReviewItem, b: ReviewItem) => a.state.due - b.state.due;
		const isNew = (i: ReviewItem) => i.state.state === CardStateKind.New;
		const learning = from.filter((i) => isLearning(i) && i.state.due <= now).sort(byDue);
		const review = from
			.filter((i) => i.state.state === CardStateKind.Review && i.state.due <= now)
			.sort(byDue);
		const waiting = new Set(
			from.filter((i) => isNew(i) && !startedToday.has(i.card.id)).map((i) => i.card.id)
		);
		const picked = new Set([...startedToday, ...[...waiting].slice(0, newLeft)]);
		const fresh = from.filter((i) => isNew(i) && picked.has(i.card.id));
		const soon = from
			.filter((i) => isLearning(i) && i.state.due > now && i.state.due <= now + aheadMs)
			.sort(byDue);
		return [...learning, ...review, ...fresh, ...soon];
	}

	return {
		front: plan(items.filter((i) => i.side === 'front')),
		back: plan(items.filter((i) => i.side === 'back')),
		// Both directions of every card. Each has its own schedule, so each comes when it is due.
		mixed: plan(items)
	};
}
