/**
 * Today's queues for the three review directions. Each side of a card has its own schedule, because
 * knowing a word when you see it does not mean you can recall it. Pure functions, no database.
 */
import type { Card, CardSide } from '#lib/db/index.js';
import type { ReviewDirection } from '#lib/settings/index.js';
import {
	buildQueue,
	CardStateKind,
	DEFAULT_NEW_PER_DAY,
	newCardsIntroducedToday,
	type SrsCardState,
	type TodayReview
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
	/** New cards per day, both directions together. */
	newPerDay?: number;
	/** Also take cards being learned that come due within this time, at the end of the queue. */
	aheadMs?: number;
	random?: () => number;
}

const keyOf = (cardId: string, side: CardSide) => `${side} ${cardId}`;

const isLearning = ({ state }: ReviewItem) =>
	state.state === CardStateKind.Learning || state.state === CardStateKind.Relearning;

/** Mixes two lists at random. Each keeps its own order. */
export function mix<T>(a: T[], b: T[], random: () => number = Math.random): T[] {
	const out: T[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		const left = a.length - i;
		out.push(random() * (left + b.length - j) < left ? a[i++] : b[j++]);
	}
	return out;
}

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

export function buildQueues(input: QueuesInput): ReviewQueues {
	const { items, now, aheadMs = 0, random } = input;
	const limit = input.newPerDay ?? DEFAULT_NEW_PER_DAY;
	const byKey = new Map(items.map((i) => [keyOf(i.card.id, i.side), i]));
	const reviews: TodayReview[] = input.reviews.map((r) => ({
		cardId: keyOf(r.cardId, r.side),
		state: r.state,
		reviewedAt: r.reviewedAt
	}));

	/** Learning, review and new cards of `from`, plus the learning cards that are due soon. */
	function plan(from: ReviewItem[], newPerDay: number) {
		const q = buildQueue(
			from.map((i) => ({ id: keyOf(i.card.id, i.side), state: i.state })),
			now,
			reviews,
			{ newPerDay }
		);
		const get = (list: { id: string }[]) => list.map((c) => byKey.get(c.id)!);
		const soon = from
			.filter((i) => isLearning(i) && i.state.due > now && i.state.due <= now + aheadMs)
			.sort((a, b) => a.state.due - b.state.due);
		return { learning: get(q.learning), review: get(q.review), fresh: get(q.new), soon };
	}

	const side = (s: CardSide) => (i: ReviewItem) => i.side === s;
	const oneWay = (s: CardSide) => {
		const q = plan(items.filter(side(s)), limit);
		return [...q.learning, ...q.review, ...q.fresh, ...q.soon];
	};

	function mixed(): ReviewItem[] {
		const seen = new Set(reviews.map((r) => r.cardId));
		const other = (i: ReviewItem): CardSide => (i.side === 'front' ? 'back' : 'front');
		const allowed = items.filter((i) => {
			if (isLearning(i)) return true;
			// Seeing one side makes the other easy, so the other one waits until tomorrow.
			if (seen.has(keyOf(i.card.id, other(i)))) return false;
			// Recalling a word starts once it is known by sight.
			return (
				i.side === 'front' ||
				i.state.state !== CardStateKind.New ||
				byKey.get(keyOf(i.card.id, 'front'))?.state.state === CardStateKind.Review
			);
		});
		const q = plan(allowed, Infinity);
		// One side per card, for the same reason.
		const taken = new Set<string>();
		const once = (list: ReviewItem[]) =>
			list.filter((i) => !taken.has(i.card.id) && taken.add(i.card.id));
		const learning = once(q.learning);
		const soon = once(q.soon);
		const review = once(q.review);
		const freshAll = once(q.fresh);
		const newLeft = Math.max(0, limit - newCardsIntroducedToday(reviews, now));
		const fresh = mix(freshAll.filter(side('front')), freshAll.filter(side('back')), random).slice(
			0,
			newLeft
		);
		const rest = [...review, ...fresh];
		return [
			...learning,
			...mix(rest.filter(side('front')), rest.filter(side('back')), random),
			...soon
		];
	}

	return { front: oneWay('front'), back: oneWay('back'), mixed: mixed() };
}
