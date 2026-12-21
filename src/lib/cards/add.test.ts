import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';

let db: Db;
let repos: Repos;
vi.mock('#lib/db/index.js', async (orig) => ({
	...(await orig<typeof import('#lib/db/index.js')>()),
	getRepos: async () => repos,
	openMainDb: async () => db
}));

const { addCards } = await import('./add');
const { cardKey, markDuplicates } = await import('./duplicates');
const { createCard, updateCard } = await import('./service');
const { approveImport } = await import('../notes/service');
const { saveImport } = await import('../transfer/import');
const { addWordsAsCards } = await import('../talk/summary');

beforeEach(async () => {
	db = await openTestDb();
	repos = createRepos(db);
});

const word = (front: string) => ({ front, back: 'b', part_of_speech: '', example: '' });
const fronts = async () => (await repos.cards.list()).map((c) => c.front).sort();
/** Makes saving the card with this front fail. */
const failOn = (front: string) =>
	db.exec(
		`CREATE TRIGGER fail BEFORE INSERT ON cards WHEN NEW.front = '${front}'
		 BEGIN SELECT RAISE(ABORT, 'boom'); END`
	);

describe('duplicate rule', () => {
	it('trims, collapses spaces, ignores case and keeps accents', () => {
		expect(cardKey('  La   Casa ')).toBe(cardKey('la casa'));
		expect(cardKey('ÑANDÚ')).toBe(cardKey('ñandú'));
		expect(cardKey('sí')).toBe(cardKey('si\u0301'));
		expect(cardKey('si')).not.toBe(cardKey('sí'));
	});
	it('flags existing words and repeats within the list', () => {
		const out = markDuplicates([word('La Casa'), word('gato'), word(' GATO ')], ['la  casa']);
		expect(out.map((w) => w.duplicate)).toEqual([true, false, true]);
	});
});

describe('addCards', () => {
	it('adds cards with state, in order, and reports duplicates', async () => {
		await repos.cards.create({ front: 'la casa', back: 'house' });
		const out = await addCards(db, [word('La Casa'), word('b'), word('a'), word(' B ')], {
			now: () => 1000
		});
		expect(out.added.map((c) => c.front)).toEqual(['b', 'a']);
		expect(out.added[0].created_at).toBeLessThan(out.added[1].created_at);
		expect(out.skipped.map((c) => c.front)).toEqual(['La Casa', ' B ']);
		expect((await repos.cardState.listAll()).map((s) => s.due)).toEqual([1000, 1000]);
	});
	it('ignores deleted cards', async () => {
		const c = await repos.cards.create({ front: 'hola', back: 'x' });
		await repos.cards.softDelete(c.id);
		expect((await addCards(db, [word('hola')])).added).toHaveLength(1);
	});
	it('rolls everything back when one insert fails', async () => {
		await failOn('two');
		await expect(addCards(db, [word('one'), word('two')])).rejects.toThrow('boom');
		expect(await fronts()).toEqual([]);
		expect(await repos.cardState.listAll()).toEqual([]);
	});
});

describe('callers', () => {
	it('adding by hand refuses a duplicate unless asked; editing is not blocked', async () => {
		const first = await createCard({ front: 'hola', back: 'a' });
		expect(await createCard({ front: 'Hola', back: 'b' })).toBeNull();
		expect(await createCard({ front: 'Hola', back: 'b' }, Date.now(), true)).not.toBeNull();
		expect(await updateCard(first!.id, { front: 'Hola', back: 'c' })).not.toBeNull();
		expect(await fronts()).toEqual(['Hola', 'Hola']);
	});

	it('CSV import and Talk skip duplicates', async () => {
		expect(await saveImport(db, [word('uno'), word('UNO')])).toBe(1);
		expect(await addWordsAsCards([word('Uno'), word('dos'), word('dos ')], 'chat')).toBe(1);
		expect(await fronts()).toEqual(['dos', 'uno']);
	});

	const notes = (words: (ReturnType<typeof word> & { allowDuplicate?: boolean })[]) => ({
		title: 'T',
		text: 'x',
		source: 'paste',
		classDate: null,
		words,
		topics: [{ name: 'Ser', summary: '', examples: [] }]
	});

	it('notes import skips duplicates unless the word was ticked', async () => {
		await repos.cards.create({ front: 'uno', back: 'x' });
		await repos.cards.create({ front: 'dos', back: 'x' });
		await approveImport(notes([word('Uno'), { ...word('Dos'), allowDuplicate: true }]));
		expect(await fronts()).toEqual(['Dos', 'dos', 'uno']);
		expect(await repos.topics.list()).toHaveLength(1);
	});

	it('notes import is all or nothing', async () => {
		await failOn('two');
		await expect(approveImport(notes([word('one'), word('two')]))).rejects.toThrow('boom');
		expect(await repos.notes.list()).toEqual([]);
		expect(await repos.topics.list()).toEqual([]);
		expect(await fronts()).toEqual([]);
	});
});
