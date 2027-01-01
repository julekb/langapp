import { describe, expect, it } from 'vitest';
import type { Card, CardSide } from '#lib/db/index.js';
import { createInitialState, type CardStateKind } from '#lib/srs/index.js';
import { buildQueues, shuffleQueue, type QueuesInput, type ReviewItem } from './queues.js';

const NOW = new Date(2026, 11, 18, 10, 0).getTime();
const DAY = 86_400_000;

const item = (id: string, side: CardSide, state = 0, due = NOW - 1): ReviewItem => ({
	card: { id } as Card,
	side,
	state: { ...createInitialState(1), state: state as CardStateKind, due }
});
const seen = (cardId: string, side: CardSide, state = 2) => ({
	cardId,
	side,
	state: state as CardStateKind,
	reviewedAt: NOW - 1000
});
const queues = (items: ReviewItem[], over: Partial<QueuesInput> = {}) => {
	const q = buildQueues({ items, reviews: [], now: NOW, ...over });
	const names = (list: ReviewItem[]) => list.map((i) => `${i.card.id}-${i.side}`);
	return { front: names(q.front), back: names(q.back), mixed: names(q.mixed) };
};

describe('shuffleQueue', () => {
	it('puts due cards in a random order and keeps later ones at the end', () => {
		const queue = [
			item('a', 'front', 1),
			item('b', 'front', 2),
			item('c', 'front'),
			item('soon', 'front', 1, NOW + 1000),
			item('later', 'front', 1, NOW + 2000)
		];
		const orders = new Set<string>();
		for (let n = 0; n < 200; n++) {
			const ids = shuffleQueue(queue, NOW).map((i) => i.card.id);
			expect(ids.slice(3)).toEqual(['soon', 'later']);
			expect(ids.slice(0, 3).sort()).toEqual(['a', 'b', 'c']);
			orders.add(
				shuffleQueue(queue, NOW)
					.map((i) => i.card.id)
					.join()
			);
		}
		expect(orders.size).toBe(6);
		expect(queue[0].card.id).toBe('a');
	});
});

describe('buildQueues', () => {
	it('gives each direction its own due cards', () => {
		const q = queues([
			item('a', 'front', 2, NOW + DAY),
			item('a', 'back', 2),
			item('b', 'front', 2),
			item('b', 'back', 2, NOW + DAY)
		]);
		expect(q.front).toEqual(['b-front']);
		expect(q.back).toEqual(['a-back']);
		expect(q.mixed.sort()).toEqual(['a-back', 'b-front']);
	});

	it('Mixed asks a card in both directions, each by its own schedule', () => {
		const due = [item('a', 'front', 2, NOW - 5), item('a', 'back', 2, NOW - 9)];
		expect(queues(due).mixed).toEqual(['a-back', 'a-front']);
		// Answering one direction does not hold the other back.
		const later = [item('a', 'front', 2, NOW + DAY), item('a', 'back', 2)];
		expect(queues(later, { reviews: [seen('a', 'front')] }).mixed).toEqual(['a-back']);
	});

	it('Mixed adds a new word in both directions, and it counts once', () => {
		const items = ['a', 'b', 'c'].flatMap((id) => [item(id, 'front'), item(id, 'back')]);
		expect(queues(items, { newPerDay: 2 }).mixed).toEqual([
			'a-front',
			'a-back',
			'b-front',
			'b-back'
		]);
		// After one direction of a: the other one is still there, and b has the second place.
		const started = [item('a', 'front', 2, NOW + DAY), ...items.slice(1)];
		const q = queues(started, { newPerDay: 2, reviews: [seen('a', 'front', 0)] });
		expect(q.mixed).toEqual(['a-back', 'b-front', 'b-back']);
		expect(q.front).toEqual(['b-front']);
		expect(q.back).toEqual(['a-back', 'b-back']);
	});

	it('a word learned in one direction takes a new place for the other', () => {
		const items = [
			item('b', 'front', 2, NOW + DAY),
			item('b', 'back'),
			item('a', 'front'),
			item('a', 'back')
		];
		expect(queues(items, { newPerDay: 1 }).mixed).toEqual(['b-back']);
	});

	it('shares the daily new card limit between the directions', () => {
		const items = ['a', 'b', 'c'].flatMap((id) => [item(id, 'front'), item(id, 'back')]);
		const q = queues(items, { newPerDay: 2, reviews: [seen('x', 'back', 0)] });
		expect([q.front.length, q.back.length, q.mixed.length]).toEqual([1, 1, 2]);
	});

	it('takes learning cards due soon only when asked, last', () => {
		const items = [item('a', 'front', 1, NOW + 1000), item('b', 'front', 2)];
		expect(queues(items).front).toEqual(['b-front']);
		for (const q of ['front', 'mixed'] as const)
			expect(queues(items, { aheadMs: 5000 })[q]).toEqual(['b-front', 'a-front']);
	});
});
