import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';
import { createInitialState } from '../srs';
import {
	BATCH_OVERLAP,
	BATCH_SIZE,
	findDuplicates,
	joinGroups,
	makeBatches
} from './find-duplicates';
import {
	mergeDuplicates,
	NOT_DUPLICATES_KEY,
	setNotDuplicates,
	undoMerge,
	withoutDismissed
} from './merge-duplicates';

const word = (id: string, front: string, back = 'b') => ({ id, front, back });
const group = (ids: string[], keep: string | null = null, reason = 'r') => ({ ids, keep, reason });
const base = { nativeLanguage: 'en' };

describe('findDuplicates', () => {
	it('sends similar cards next to each other and maps the numbers back to ids', async () => {
		let sent = '';
		const cards = [word('1', 'la casa'), word('2', 'perro'), word('3', 'Casa\n', 'house')];
		const { groups, error } = await findDuplicates(cards, {
			...base,
			getAi: async () => ({
				complete: async (o) => {
					sent = o.messages[0].content;
					return { groups: [{ cards: [1, 2], keep: 1, reason: 'Same noun' }] } as never;
				}
			})
		});
		expect(sent).toBe('1. la casa | b\n2. Casa | house\n3. perro | b');
		expect(error).toBeNull();
		expect(groups).toEqual([group(['1', '3'], '1', 'Same noun')]);
	});

	it('ignores numbers that do not exist, repeats and groups of one', async () => {
		const reply = {
			groups: [
				{ cards: [1, 99], keep: 1, reason: '' },
				{ cards: [2, 2], keep: 2, reason: '' },
				{ cards: [1, 2], keep: 99, reason: 'ok' }
			]
		};
		const { groups } = await findDuplicates([word('1', 'a'), word('2', 'b')], {
			...base,
			getAi: async () => ({ complete: async () => reply as never })
		});
		expect(groups).toEqual([group(['1', '2'], null, 'ok')]);
	});

	const banco = [word('1', 'banco', 'bank'), word('2', 'Banco', 'bench')];

	it('always finds exact copies, but leaves two meanings of one front to Claude', async () => {
		const cards = [...banco, word('3', 'sol', 'sun'), word('4', ' Sol ', 'Sun')];
		const { groups } = await findDuplicates(cards, {
			...base,
			getAi: async () => ({ complete: async () => ({ groups: [] }) as never })
		});
		expect(groups.map((g) => g.ids)).toEqual([['3', '4']]);
	});

	it('falls back to the same front when Claude fails, and reports the error', async () => {
		const failure = new Error('Offline');
		const { groups, error } = await findDuplicates(banco, {
			...base,
			getAi: async () => {
				throw failure;
			}
		});
		expect(groups.map((g) => g.ids)).toEqual([['1', '2']]);
		expect(error).toBe(failure);
	});

	it('checks a big deck in overlapping batches and counts each card once', async () => {
		const cards = Array.from({ length: BATCH_SIZE + 50 }, (_, i) =>
			word(`id${i}`, `w${String(i).padStart(4, '0')}`)
		);
		const batches = makeBatches(cards);
		expect(batches.map((b) => b.length)).toEqual([BATCH_SIZE, 50 + BATCH_OVERLAP]);
		expect(new Set(batches.flat()).size).toBe(cards.length);

		const progress: number[] = [];
		await findDuplicates(cards, {
			...base,
			getAi: async () => ({ complete: async () => ({ groups: [] }) as never }),
			onProgress: (n) => progress.push(n)
		});
		expect(progress).toEqual([BATCH_SIZE, cards.length]);
	});

	it('joins groups that share a card', () => {
		expect(
			joinGroups([
				group(['a', 'b'], null, 'one'),
				group(['c', 'd'], 'd', 'two'),
				group(['x', 'y'], 'x', 'three'),
				group(['b', 'c'], 'b', 'four')
			])
		).toEqual([group(['a', 'b', 'c', 'd'], 'd', 'one'), group(['x', 'y'], 'x', 'three')]);
	});
});

describe('mergeDuplicates', () => {
	let db: Db;
	let repos: Repos;
	beforeEach(async () => {
		db = await openTestDb();
		repos = createRepos(db);
	});

	async function pair() {
		const keep = await repos.cards.create({ front: 'la casa', back: 'house', tags: ['a'] });
		const dup = await repos.cards.create({
			front: 'casa',
			back: 'home',
			tags: ['b', 'a'],
			example: 'Mi casa.'
		});
		await repos.cardState.save({ card_id: keep.id, side: 'front', ...createInitialState(1) });
		await repos.cardState.save({
			card_id: dup.id,
			side: 'front',
			...createInitialState(1),
			state: 2,
			stability: 12,
			reps: 5,
			due: 999
		});
		return { keep, dup };
	}

	it('keeps the best progress, all tags and the missing example; undo restores it all', async () => {
		const { keep, dup } = await pair();
		const undo = await mergeDuplicates(db, [{ keepId: keep.id, removeIds: [dup.id] }]);

		expect(undo.removedIds).toEqual([dup.id]);
		expect(await repos.cards.list()).toMatchObject([
			{ id: keep.id, front: 'la casa', back: 'house', tags: ['a', 'b'], example: 'Mi casa.' }
		]);
		expect(await repos.cardState.get(keep.id, 'front')).toMatchObject({
			stability: 12,
			reps: 5,
			due: 999
		});

		await undoMerge(db, undo);
		expect(await repos.cards.get(keep.id)).toMatchObject({ tags: ['a'], example: '' });
		expect(await repos.cards.get(dup.id)).toMatchObject({ front: 'casa', example: 'Mi casa.' });
		expect(await repos.cardState.get(keep.id, 'front')).toMatchObject({
			state: 0,
			reps: 0,
			due: 1
		});
		expect(await repos.cardState.get(dup.id, 'front')).toMatchObject({ stability: 12, reps: 5 });
	});

	it('removes nothing when the card to keep is gone', async () => {
		const { keep, dup } = await pair();
		await repos.cards.softDelete(keep.id);
		const undo = await mergeDuplicates(db, [{ keepId: keep.id, removeIds: [dup.id] }]);
		expect(undo.removedIds).toEqual([]);
		expect(await repos.cards.get(dup.id)).not.toBeNull();
	});

	it('remembers "not duplicates" until a new card joins the group', async () => {
		await setNotDuplicates(db, ['b', 'a'], true);
		const left = await withoutDismissed(repos, [group(['a', 'b']), group(['a', 'b', 'c'])]);
		expect(left.map((g) => g.ids)).toEqual([['a', 'b', 'c']]);
		await setNotDuplicates(db, ['a', 'b'], false);
		expect(await repos.settings.get(NOT_DUPLICATES_KEY)).toEqual([]);
	});
});
