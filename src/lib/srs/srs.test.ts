import { describe, expect, it } from 'vitest';
import {
	buildQueue,
	CardStateKind,
	createInitialState,
	formatInterval,
	previewIntervals,
	RATINGS,
	reviewCard,
	startOfLocalDay,
	type QueueCard,
	type Rating,
	type SrsCardState,
	type TodayReview
} from './index';

const MIN = 60_000;
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 18, 10, 0, 0).getTime();

function learning(): SrsCardState {
	return reviewCard(createInitialState(NOW), 1, NOW).state;
}
function review(): SrsCardState {
	let s = createInitialState(NOW);
	let t = NOW;
	for (let i = 0; i < 4 && s.state !== CardStateKind.Review; i++) {
		s = reviewCard(s, 3, t).state;
		t = s.due;
	}
	expect(s.state).toBe(CardStateKind.Review);
	return s;
}
function relearning(): SrsCardState {
	const s = review();
	const r = reviewCard(s, 1, s.due).state;
	expect(r.state).toBe(CardStateKind.Relearning);
	return r;
}

describe('createInitialState', () => {
	it('is a new card due now', () => {
		const s = createInitialState(NOW);
		expect(s).toMatchObject({ state: CardStateKind.New, reps: 0, lapses: 0, last_review: null });
		expect(s.due).toBe(NOW);
	});
});

describe('reviewCard', () => {
	const starts: [string, () => SrsCardState][] = [
		['new', () => createInitialState(NOW)],
		['learning', learning],
		['review', review],
		['relearning', relearning]
	];

	for (const [name, make] of starts) {
		for (const rating of RATINGS) {
			it(`${name} + rating ${rating}`, () => {
				const before = make();
				const frozen = structuredClone(before);
				const at = before.state === CardStateKind.New ? NOW : before.due;
				const { state, log } = reviewCard(before, rating, at);
				expect(before).toEqual(frozen);
				expect(state.due).toBeGreaterThan(at);
				expect(state.last_review).toBe(at);
				expect(state.reps).toBe(before.reps + 1);
				expect(log.rating).toBe(rating);
				expect(log.state).toBe(before.state);
				expect(log.reviewed_at).toBe(at);
				if (before.state === CardStateKind.Review && rating === 1) {
					expect(state.state).toBe(CardStateKind.Relearning);
					expect(state.lapses).toBe(before.lapses + 1);
				}
				if (before.state === CardStateKind.Review && rating > 1) {
					expect(state.state).toBe(CardStateKind.Review);
				}
				if (rating === 4) expect(state.state).toBe(CardStateKind.Review);
			});
		}
	}

	describe.each(starts.filter(([name]) => name !== 'review'))('repeats of a %s card', (_, make) => {
		const grade = (s: SrsCardState, r: Rating) => reviewCard(s, r, s.due).state;

		it('Good finishes it for at least a day', () => {
			const s = make();
			const next = grade(s, 3);
			expect(next.state).toBe(CardStateKind.Review);
			expect(next.due - s.due).toBeGreaterThanOrEqual(DAY);
		});

		it('Hard brings it back once, then sends it to tomorrow', () => {
			const once = grade(make(), 2);
			expect(once.state).not.toBe(CardStateKind.Review);
			const twice = grade(once, 2);
			expect(twice).toMatchObject({
				state: CardStateKind.Review,
				due: once.due + DAY,
				scheduled_days: 1,
				learning_steps: 0
			});
		});

		it('Again always brings it back, and Hard after it repeats once more', () => {
			let s = grade(make(), 2);
			for (let i = 0; i < 5; i++) {
				const next = grade(s, 1);
				expect(next.state).not.toBe(CardStateKind.Review);
				expect(next.due - s.due).toBe(10 * MIN);
				s = next;
			}
			s = grade(s, 2);
			expect(s.state).not.toBe(CardStateKind.Review);
			expect(grade(s, 2).state).toBe(CardStateKind.Review);
		});
	});

	it('a card left after one Good by an older version goes on normally', () => {
		const old = { ...learning(), learning_steps: 1 };
		expect(reviewCard(old, 1, old.due).state.due - old.due).toBe(10 * MIN);
		expect(reviewCard(old, 2, old.due).state.state).toBe(CardStateKind.Review);
		expect(reviewCard(old, 3, old.due).state.state).toBe(CardStateKind.Review);
	});

	it('orders intervals Again < Hard <= Good < Easy for a review card', () => {
		const s = review();
		const due = RATINGS.map((r) => reviewCard(s, r, s.due).state.due);
		expect(due[0]).toBeLessThan(due[1]);
		expect(due[1]).toBeLessThanOrEqual(due[2]);
		expect(due[2]).toBeLessThan(due[3]);
	});

	it('higher retention gives shorter intervals', () => {
		const s = review();
		const lo = reviewCard(s, 3, s.due, { retention: 0.8 }).state.due;
		const hi = reviewCard(s, 3, s.due, { retention: 0.97 }).state.due;
		expect(hi).toBeLessThan(lo);
	});
});

describe('previewIntervals', () => {
	it('matches what reviewCard produces', () => {
		const s = review();
		const preview = previewIntervals(s, s.due);
		expect(preview.map((p) => p.rating)).toEqual([1, 2, 3, 4]);
		for (const p of preview) {
			expect(p.due).toBe(reviewCard(s, p.rating as Rating, s.due).state.due);
		}
	});

	it('shows short steps for a new card', () => {
		const labels = previewIntervals(createInitialState(NOW), NOW).map((p) => p.label);
		expect(labels.slice(0, 2)).toEqual(['10 min', '15 min']);
		expect(labels[2]).toMatch(/day/);
	});
});

describe('formatInterval', () => {
	it.each([
		[30_000, '1 min'],
		[MIN, '1 min'],
		[10 * MIN, '10 min'],
		[3 * 3_600_000, '3 h'],
		[DAY, '1 day'],
		[2 * DAY, '2 days'],
		[4 * DAY, '4 days'],
		[29 * DAY, '29 days'],
		[90 * DAY, '3 mo'],
		[400 * DAY, '1.1 yr']
	])('%i ms -> %s', (ms, label) => {
		expect(formatInterval(NOW + ms, NOW)).toBe(label);
	});
});

describe('buildQueue', () => {
	const card = (id: string, state: SrsCardState): QueueCard => ({ id, state });
	const withDue = (s: SrsCardState, due: number): SrsCardState => ({ ...s, due });
	const fresh = (id: string) => card(id, createInitialState(NOW));

	it('orders learning, then review, then new', () => {
		const cards = [
			fresh('n1'),
			card('r1', withDue(review(), NOW - DAY)),
			card('l1', withDue(learning(), NOW - MIN)),
			card('rl', withDue(relearning(), NOW - 2 * MIN)),
			card('r0', withDue(review(), NOW - 2 * DAY))
		];
		expect(buildQueue(cards, NOW, []).all.map((c) => c.id)).toEqual(['rl', 'l1', 'r0', 'r1', 'n1']);
	});

	it('leaves out cards that are not due yet', () => {
		const cards = [
			card('future-r', withDue(review(), NOW + DAY)),
			card('future-l', withDue(learning(), NOW + 5 * MIN))
		];
		expect(buildQueue(cards, NOW, []).all).toEqual([]);
	});

	it('caps new cards at the daily limit (default 20)', () => {
		const cards = Array.from({ length: 30 }, (_, i) => fresh(`n${i}`));
		expect(buildQueue(cards, NOW, []).new).toHaveLength(20);
		expect(buildQueue(cards, NOW, [], { newPerDay: 5 }).new.map((c) => c.id)).toEqual([
			'n0',
			'n1',
			'n2',
			'n3',
			'n4'
		]);
		expect(buildQueue(cards, NOW, [], { newPerDay: 0 }).new).toEqual([]);
	});

	it('subtracts new cards already started today, counting each card once', () => {
		const cards = Array.from({ length: 10 }, (_, i) => fresh(`n${i}`));
		const today: TodayReview[] = [
			{ cardId: 'a', state: CardStateKind.New, reviewedAt: NOW - 3_600_000 },
			{ cardId: 'a', state: CardStateKind.New, reviewedAt: NOW - 3_000_000 },
			{ cardId: 'b', state: CardStateKind.New, reviewedAt: NOW - 2_000_000 },
			{ cardId: 'c', state: CardStateKind.Review, reviewedAt: NOW - 1_000_000 }
		];
		expect(buildQueue(cards, NOW, today, { newPerDay: 5 }).new).toHaveLength(3);
		expect(buildQueue(cards, NOW, today, { newPerDay: 2 }).new).toHaveLength(0);
	});

	it('resets the new-card count at local midnight', () => {
		const cards = Array.from({ length: 10 }, (_, i) => fresh(`n${i}`));
		const midnight = startOfLocalDay(NOW);
		const reviews: TodayReview[] = [
			{ cardId: 'a', state: CardStateKind.New, reviewedAt: midnight - 1 },
			{ cardId: 'b', state: CardStateKind.New, reviewedAt: midnight - 2 }
		];
		// Just before midnight the reviews count; one minute after they don't.
		expect(buildQueue(cards, midnight - MIN, reviews, { newPerDay: 2 }).new).toHaveLength(0);
		expect(buildQueue(cards, midnight + MIN, reviews, { newPerDay: 2 }).new).toHaveLength(2);
		// A review exactly at midnight belongs to the new day.
		const atMidnight: TodayReview[] = [
			{ cardId: 'a', state: CardStateKind.New, reviewedAt: midnight }
		];
		expect(buildQueue(cards, midnight + MIN, atMidnight, { newPerDay: 2 }).new).toHaveLength(1);
	});
});
