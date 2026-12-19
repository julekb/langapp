import { describe, expect, it } from 'vitest';
import { createRepos } from '#lib/db/index.js';
import { openTestDb } from '#lib/db/testing.js';
import { createInitialState, reviewCard } from '#lib/srs/index.js';
import { areaPath, loadVocabStats, vocabStats } from './vocab';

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
		const s = vocabStats(cards, states, [], NOW);
		expect(s).toMatchObject({ total: 5, known: 1, learning: 2, newCount: 2 });
	});

	it('counts words added this week and grows by creation date', () => {
		const cards = [
			{ id: 'old', created_at: NOW - 60 * DAY },
			{ id: 'mid', created_at: NOW - 10 * DAY },
			{ id: 'new', created_at: NOW - 2 * DAY }
		];
		const s = vocabStats(cards, [], [], NOW);
		expect(s.addedThisWeek).toBe(1);
		expect(s.growth).toHaveLength(12);
		expect(s.growth.at(-1)).toMatchObject({ at: NOW, all: 3, known: 0 });
		expect(s.growth.at(-2)?.all).toBe(2);
		expect(s.growth[0].all).toBe(0);
	});

	it('tracks when a word became known from review logs', () => {
		const cards = [{ id: 'a', created_at: NOW - 80 * DAY }];
		// Reviewed 5 weeks ago (New -> Learning), then 3 weeks ago (Learning -> Review).
		const logs = [
			{ card_id: 'a', state: 0, reviewed_at: NOW - 35 * DAY },
			{ card_id: 'a', state: 1, reviewed_at: NOW - 21 * DAY }
		];
		const s = vocabStats(cards, [{ card_id: 'a', state: 2 }], logs, NOW);
		const knownByWeek = s.growth.map((g) => g.known);
		expect(knownByWeek.slice(-4)).toEqual([1, 1, 1, 1]);
		expect(knownByWeek.slice(-6, -4)).toEqual([0, 0]);
		expect(s.known).toBe(1);
	});

	it('ignores logs of deleted cards', () => {
		const logs = [{ card_id: 'gone', state: 0, reviewed_at: NOW - DAY }];
		const s = vocabStats([], [], logs, NOW);
		expect(s.total).toBe(0);
		expect(s.growth.every((g) => g.all === 0 && g.known === 0)).toBe(true);
	});
});

describe('areaPath', () => {
	it('draws a closed area scaled to max', () => {
		expect(areaPath([0, 10], 10, 100, 12)).toBe('M0 12 L0.0 12.0 L100.0 2.0 L100 12 Z');
	});

	it('handles empty and single values', () => {
		expect(areaPath([], 1, 100, 12)).toBe('');
		expect(areaPath([5], 5, 100, 12)).toBe('M0 12 L0.0 2.0 L100 2.0 L100 12 Z');
	});
});

describe('loadVocabStats', () => {
	it('reads cards, states and logs from the database', async () => {
		const db = await openTestDb();
		const repos = createRepos(db, { deviceId: async () => 'dev' });
		const a = await repos.cards.create({ front: 'casa', back: 'house' });
		await repos.cards.create({ front: 'perro', back: 'dog' });
		const r = reviewCard(createInitialState(NOW - DAY), 4, NOW - DAY);
		await repos.cardState.save({ card_id: a.id, ...r.state });
		await repos.reviewLogs.append({ card_id: a.id, ...r.log, duration_ms: 0 });

		const s = await loadVocabStats(db, Date.now());
		expect(s).toMatchObject({ total: 2, known: 1, learning: 0, newCount: 1 });
		expect(s.growth.at(-1)?.known).toBe(1);
	});
});
