import { beforeEach, describe, expect, it } from 'vitest';
import { createRepos, type Db, type Repos } from '#lib/db/index.js';
import { openTestDb } from '#lib/db/testing.js';
import { createInitialState, previewIntervals, reviewCard } from '#lib/srs/index.js';
import {
	describeNextDue,
	gradeItem,
	loadQueues,
	nextDueAfter,
	todayQueue,
	undoGrade
} from './session.js';

const NOW = new Date(2026, 11, 18, 10, 0).getTime();
let db: Db;
let repos: Repos;

async function addCard(front: string, createdAt: number) {
	const card = await repos.cards.create({ front, back: `${front}-en` });
	await db.run('UPDATE cards SET created_at = ? WHERE id = ?', [createdAt, card.id]);
	return card;
}

beforeEach(async () => {
	db = await openTestDb();
	repos = createRepos(db);
	await repos.meta.set('device_id', 'dev-1');
	await repos.settings.set('reviewDirection', 'front');
});

describe('todayQueue', () => {
	it('lists new cards newest first, with or without stored state', async () => {
		const b = await addCard('b', 2000);
		const a = await addCard('a', 1000);
		await repos.cardState.save({ card_id: a.id, side: 'front', ...createInitialState(1000) });
		const items = await todayQueue(db, NOW);
		expect(items.map((i) => i.card.id)).toEqual([b.id, a.id]);
	});

	it('respects the daily new card limit from settings', async () => {
		for (let i = 0; i < 5; i++) await addCard(`w${i}`, 1000 + i);
		await repos.settings.set('newPerDay', 3);
		expect(await todayQueue(db, NOW)).toHaveLength(3);
	});

	it('is empty when nothing is due', async () => {
		await addCard('x', 1000);
		const [item] = await todayQueue(db, NOW);
		await gradeItem(db, item, 4, NOW, 0);
		expect(await todayQueue(db, NOW)).toHaveLength(0);
	});
});

describe('gradeItem', () => {
	it('saves state and log matching the scheduler output', async () => {
		const card = await addCard('hola', 1000);
		const [item] = await todayQueue(db, NOW);
		const result = await gradeItem(db, item, 3, NOW, 4321);

		const expected = reviewCard(item.state, 3, NOW);
		expect(result).toEqual(expected);
		const stored = await repos.cardState.get(card.id, 'front');
		expect(stored).toMatchObject(expected.state);
		const logs = await repos.reviewLogs.listByCard(card.id);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatchObject({ ...expected.log, duration_ms: 4321, device_id: 'dev-1' });
	});

	it('uses the preview interval as the next due time', async () => {
		const card = await addCard('hola', 1000);
		const [item] = await todayQueue(db, NOW);
		const preview = previewIntervals(item.state, NOW);
		await gradeItem(db, item, 4, NOW, 0);
		expect((await repos.cardState.get(card.id, 'front'))!.due).toBe(preview[3].due);
	});

	it('rolls back the state when the log cannot be written', async () => {
		const card = await addCard('hola', 1000);
		const [item] = await todayQueue(db, NOW);
		await db.exec('DROP TABLE review_logs');
		await expect(gradeItem(db, item, 3, NOW, 0)).rejects.toThrow();
		expect(await repos.cardState.get(card.id, 'front')).toBeNull();
	});

	it('counts toward the daily new limit', async () => {
		for (let i = 0; i < 3; i++) await addCard(`w${i}`, 1000 - i);
		await repos.settings.set('newPerDay', 2);
		const first = await todayQueue(db, NOW);
		for (const item of first) await gradeItem(db, item, 3, NOW, 0);
		// Both new cards were started today; the third must wait for tomorrow.
		const again = await todayQueue(db, NOW + 60_000);
		expect(again.every((i) => i.card.front !== 'w2')).toBe(true);
	});
});

describe('undoGrade', () => {
	it('grade, undo and grade again is the same as grading once, with one log', async () => {
		const card = await addCard('hola', 1000);
		await repos.cardState.save({ card_id: card.id, side: 'front', ...createInitialState(1000) });
		const [item] = await todayQueue(db, NOW);

		await gradeItem(db, item, 1, NOW, 100, { logId: 'first' });
		await undoGrade(db, item, 'first');
		expect(await repos.cardState.get(card.id, 'front')).toMatchObject(item.state);
		expect(await repos.reviewLogs.listByCard(card.id)).toEqual([]);

		const [again] = await todayQueue(db, NOW);
		expect(again).toEqual(item);
		await gradeItem(db, again, 3, NOW, 100, { logId: 'second' });
		const once = reviewCard(item.state, 3, NOW);
		expect(await repos.cardState.get(card.id, 'front')).toMatchObject(once.state);
		const logs = await repos.reviewLogs.listByCard(card.id);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatchObject({ id: 'second', ...once.log });
	});

	it('gives the restored state a newer updated_at', async () => {
		const card = await addCard('hola', 1000);
		const [item] = await todayQueue(db, NOW);
		await gradeItem(db, item, 4, NOW, 0, { logId: 'x' });
		await db.run('UPDATE card_state SET updated_at = 5 WHERE card_id = ?', [card.id]);
		await undoGrade(db, item, 'x');
		expect((await repos.cardState.get(card.id, 'front'))!.updated_at).toBeGreaterThan(5);
	});

	it('a card without a state row is new again, and only that log goes', async () => {
		const a = await addCard('a', 2000);
		await addCard('b', 1000);
		const [first, second] = await todayQueue(db, NOW);
		await gradeItem(db, first, 4, NOW, 0, { logId: 'a' });
		await gradeItem(db, second, 4, NOW, 0, { logId: 'b' });
		await undoGrade(db, first, 'a');
		expect((await todayQueue(db, NOW)).map((i) => i.card.id)).toEqual([a.id]);
		expect((await repos.cardState.get(a.id, 'front'))!.reps).toBe(0);
		expect(await repos.reviewLogs.listBetween(0, NOW + 1)).toMatchObject([{ id: 'b' }]);
	});

	it('keeps the grade when the log cannot be removed', async () => {
		const card = await addCard('hola', 1000);
		const [item] = await todayQueue(db, NOW);
		const result = await gradeItem(db, item, 4, NOW, 0, { logId: 'x' });
		await db.exec('DROP TABLE review_logs');
		await expect(undoGrade(db, item, 'x')).rejects.toThrow();
		expect(await repos.cardState.get(card.id, 'front')).toMatchObject(result.state);
	});
});

describe('separate schedules', () => {
	it('a grade in one direction leaves the other schedule alone, and Undo too', async () => {
		const card = await addCard('hola', 1000);
		const { back } = await loadQueues(repos, NOW);
		await gradeItem(db, back[0], 4, NOW, 0, { logId: 'x' });
		expect(await repos.cardState.get(card.id, 'front')).toBeNull();
		expect((await repos.cardState.get(card.id, 'back'))!.reps).toBe(1);
		expect(await repos.reviewLogs.listByCard(card.id)).toMatchObject([{ side: 'back' }]);

		const after = await loadQueues(repos, NOW);
		expect(after.front).toHaveLength(1);
		expect(after.back).toHaveLength(0);
		expect(await nextDueAfter(db, NOW, 'front')).toBeNull();
		expect(await nextDueAfter(db, NOW, 'back')).toBeGreaterThan(NOW);

		await undoGrade(db, back[0], 'x');
		expect((await repos.cardState.get(card.id, 'back'))!.reps).toBe(0);
		expect(await repos.cardState.get(card.id, 'front')).toBeNull();
	});

	it('todayQueue follows the chosen direction', async () => {
		await addCard('hola', 1000);
		await repos.settings.set('reviewDirection', 'back');
		expect((await todayQueue(db, NOW)).map((i) => i.side)).toEqual(['back']);
	});
});

describe('end screen helpers', () => {
	it('finds the earliest future due time', async () => {
		const c = await addCard('x', 1000);
		const r = reviewCard(createInitialState(1000), 3, NOW);
		await repos.cardState.save({ card_id: c.id, side: 'front', ...r.state });
		expect(await nextDueAfter(db, NOW)).toBe(r.state.due);
		expect(await nextDueAfter(db, r.state.due + 1)).toBeNull();
	});

	it('describes the next due time', () => {
		expect(describeNextDue(null, NOW)).toMatch(/No cards/);
		expect(describeNextDue(NOW + 10 * 60_000, NOW)).toBe('Next card in 10 min.');
		expect(describeNextDue(new Date(2026, 11, 19, 9).getTime(), NOW)).toBe('Next card tomorrow.');
		expect(describeNextDue(new Date(2026, 11, 22, 9).getTime(), NOW)).toBe('Next card in 4 days.');
	});
});
