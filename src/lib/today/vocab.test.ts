import { describe, expect, it } from 'vitest';
import { createRepos } from '#lib/db/index.js';
import { openTestDb } from '#lib/db/testing.js';
import { createInitialState, reviewCard } from '#lib/srs/index.js';
import { loadVocabStats, vocabStats } from './vocab';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 19, 12).getTime();

describe('vocabStats', () => {
	it('counts stages from the current FSRS state', () => {
		const cards = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, created_at: NOW - 30 * DAY }));
		const states = [
			{ card_id: 'a', state: 2 },
			{ card_id: 'b', state: 1 },
			{ card_id: 'c', state: 3 },
			{ card_id: 'd', state: 0 }
		];
		const s = vocabStats(cards, states, NOW);
		expect(s).toMatchObject({ total: 5, known: 1, learning: 2, newCount: 2 });
	});

	it('counts words added this week', () => {
		const cards = [
			{ id: 'old', created_at: NOW - 60 * DAY },
			{ id: 'mid', created_at: NOW - 10 * DAY },
			{ id: 'new', created_at: NOW - 2 * DAY }
		];
		expect(vocabStats(cards, [], NOW).addedThisWeek).toBe(1);
	});

	it('counts the better known side of a card', () => {
		const cards = [{ id: 'a', created_at: 0 }];
		const both = [2, 1].map((state) => ({ card_id: 'a', state }));
		expect(vocabStats(cards, both, NOW).known).toBe(1);
		expect(vocabStats(cards, both.reverse(), NOW).known).toBe(1);
	});

	it('ignores states of deleted cards', () => {
		const s = vocabStats([], [{ card_id: 'gone', state: 2 }], NOW);
		expect(s).toMatchObject({ total: 0, known: 0, learning: 0, newCount: 0 });
	});
});

describe('loadVocabStats', () => {
	it('reads cards and states from the database', async () => {
		const db = await openTestDb();
		const repos = createRepos(db, { deviceId: async () => 'dev' });
		const a = await repos.cards.create({ front: 'casa', back: 'house' });
		await repos.cards.create({ front: 'perro', back: 'dog' });
		const r = reviewCard(createInitialState(NOW - DAY), 4, NOW - DAY);
		await repos.cardState.save({ card_id: a.id, side: 'front', ...r.state });

		const s = await loadVocabStats(db, Date.now());
		expect(s).toMatchObject({ total: 2, known: 1, learning: 0, newCount: 1 });
	});
});
