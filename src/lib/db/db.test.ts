import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from './db';
import { MIGRATIONS, SCHEMA_VERSION, migrate } from './migrations';
import { createRepos, type Repos } from './repos';
import { DATA_TABLES } from './tables';
import { openOldTestDb, openTestDb, openTestDbFromBytes } from './testing';
import type { CardStateInput, ReviewLogInput } from './types';

let db: Db;
let repos: Repos;
let clock: number;

beforeEach(async () => {
	db = await openTestDb();
	clock = 1_000;
	repos = createRepos(db, { now: () => clock });
	await repos.meta.set('device_id', 'dev-1');
});

const state = (card_id: string, over: Partial<CardStateInput> = {}): CardStateInput => ({
	card_id,
	side: 'front',
	due: 5000,
	stability: 1.5,
	difficulty: 5.2,
	elapsed_days: 0,
	scheduled_days: 1,
	learning_steps: 0,
	reps: 1,
	lapses: 0,
	state: 2,
	last_review: 4000,
	...over
});

const log = (card_id: string, over: Partial<ReviewLogInput> = {}): ReviewLogInput => ({
	card_id,
	rating: 3,
	state: 0,
	due: 1000,
	stability: 0,
	difficulty: 0,
	elapsed_days: 0,
	last_elapsed_days: 0,
	scheduled_days: 0,
	learning_steps: 0,
	reviewed_at: 2000,
	duration_ms: 3500,
	...over
});

describe('migrations', () => {
	it('creates the schema and stores schema_version', async () => {
		expect(await repos.meta.get('schema_version')).toBe(String(SCHEMA_VERSION));
		const tables = await db.all<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
		);
		expect(tables.map((t) => t.name)).toEqual(
			expect.arrayContaining([
				'cards',
				'card_state',
				'review_logs',
				'settings',
				'local_meta',
				'notes',
				'topics',
				'writing_attempts'
			])
		);
	});

	it('lists every table except local_meta in DATA_TABLES, so none is missed by sync', async () => {
		const tables = await db.all<{ name: string }>(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'local_meta' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name"
		);
		expect(DATA_TABLES.map((t) => t.table).sort()).toEqual(tables.map((t) => t.name));
		for (const { table, key, appendOnly } of DATA_TABLES) {
			const cols = await db.all<{ name: string; pk: number }>(`PRAGMA table_info(${table})`);
			expect(cols.filter((c) => c.pk).map((c) => c.name)).toEqual(key);
			// Merging needs `updated_at` to pick the newest row.
			if (!appendOnly) expect(cols.map((c) => c.name)).toContain('updated_at');
		}
	});

	it('is idempotent', async () => {
		await repos.cards.create({ front: 'a', back: 'b' });
		expect(await migrate(db)).toBe(SCHEMA_VERSION);
		expect(await repos.cards.count()).toBe(1);
	});

	it('creates everything in an empty database', async () => {
		const fresh = await openOldTestDb(0);
		expect(await migrate(fresh)).toBe(0);
		expect(await fresh.all('SELECT * FROM cards')).toEqual([]);
	});

	it('upgrades a version 1 database to add notes, topics and attempts', async () => {
		const fresh = await openOldTestDb(1);
		await fresh.exec(
			"INSERT INTO cards (id, front, back, created_at, updated_at) VALUES ('c1', 'a', 'b', 1, 1)"
		);
		expect(await migrate(fresh)).toBe(1);
		const r = createRepos(fresh);
		expect(await r.cards.count()).toBe(1);
		expect(await r.notes.list()).toEqual([]);
		expect(await r.topics.list()).toEqual([]);
		expect(await r.writingAttempts.list()).toEqual([]);
		expect(await r.meta.get('schema_version')).toBe(String(SCHEMA_VERSION));
	});

	it('keeps progress and logs from before the two directions as the front schedule', async () => {
		const old = await openOldTestDb(3);
		await old.exec(`
			INSERT INTO cards (id, front, back, created_at, updated_at) VALUES ('c1', 'a', 'b', 1, 1);
			INSERT INTO card_state VALUES ('c1', 99, 12.5, 5, 3, 7, 0, 4, 1, 2, 50, 51);
			INSERT INTO review_logs VALUES ('l1', 'c1', 3, 2, 9, 1, 1, 0, 0, 1, 0, 50, 10, 'd');`);
		// An older device's file goes through the same upgrade when it is opened for a sync.
		const r = createRepos(await openTestDbFromBytes(await old.exportBytes()));
		expect(await r.cardState.get('c1', 'front')).toMatchObject({
			due: 99,
			stability: 12.5,
			reps: 4
		});
		expect(await r.cardState.get('c1', 'back')).toBeNull();
		expect(await r.reviewLogs.listByCard('c1')).toMatchObject([{ id: 'l1', side: 'front' }]);
	});

	it('version 5 puts both schedules in one table, unchanged', async () => {
		const old = await openOldTestDb(4);
		await old.exec(`
			INSERT INTO cards (id, front, back, created_at, updated_at) VALUES
				('c1', 'a', 'b', 1, 1), ('c2', 'c', 'd', 1, 1);
			INSERT INTO card_state VALUES
				('c1', 99, 12.5, 5, 3, 7, 0, 4, 1, 2, 50, 51), ('c2', 1, 0, 0, 0, 0, 0, 0, 0, 0, NULL, 1);
			INSERT INTO card_state_back VALUES ('c1', 77, 2.5, 6, 1, 2, 1, 3, 2, 3, 40, 41);`);
		await migrate(old);
		const base = { card_id: 'c1', side: 'front' };
		expect(await old.all('SELECT * FROM card_state ORDER BY card_id, side DESC')).toEqual([
			{
				...base,
				due: 99,
				stability: 12.5,
				difficulty: 5,
				elapsed_days: 3,
				scheduled_days: 7,
				learning_steps: 0,
				reps: 4,
				lapses: 1,
				state: 2,
				last_review: 50,
				updated_at: 51
			},
			{
				...base,
				side: 'back',
				due: 77,
				stability: 2.5,
				difficulty: 6,
				elapsed_days: 1,
				scheduled_days: 2,
				learning_steps: 1,
				reps: 3,
				lapses: 2,
				state: 3,
				last_review: 40,
				updated_at: 41
			},
			expect.objectContaining({ card_id: 'c2', side: 'front', state: 0, last_review: null })
		]);
	});

	it('version 5 links cards to their note by title or class date and drops the class date', async () => {
		const old = await openOldTestDb(4);
		const note = (id: string, title: string, date: number | null, at: number, deleted = false) =>
			old.run('INSERT INTO notes VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
				id,
				title,
				'paste',
				'text',
				date,
				at,
				at,
				deleted ? at : null
			]);
		const card = (id: string, source: string, at: number, tags = '["notes"]') =>
			old.run(
				'INSERT INTO cards (id, front, back, source, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
				[id, id, 'x', source, tags, at, at]
			);
		await note('n1', 'Class', null, 1000);
		await note('n2', 'Class', null, 9000);
		// Local midnight in Warsaw, Los Angeles and Auckland.
		await note('waw', 'W', Date.parse('2026-12-16T00:00:00+01:00'), 100);
		await note('lax', 'L', Date.parse('2026-11-02T00:00:00-08:00'), 200);
		await note('akl', 'A', Date.parse('2026-07-03T00:00:00+12:00'), 300);
		await note('gone', 'Twice', null, 5000, true);
		await note('live', 'Twice', null, 6000);
		await card('first', 'Class', 1001);
		await card('second', 'Class', 8999);
		await card('warsaw', '2026-12-16', 100);
		await card('la', '2026-11-02', 200);
		await card('auckland', '2026-07-03', 300);
		await card('not-deleted', 'Twice', 5000);
		await card('by-hand', 'Class', 1000, '["other"]');
		await card('no-note', 'Something else', 1000);
		await card('no-source', '', 1000);

		await migrate(old);
		const rows = await old.all<{ id: string; note_id: string | null; updated_at: number }>(
			'SELECT id, note_id, updated_at FROM cards'
		);
		expect(Object.fromEntries(rows.map((r) => [r.id, r.note_id]))).toEqual({
			first: 'n1',
			second: 'n2',
			warsaw: 'waw',
			la: 'lax',
			auckland: 'akl',
			'not-deleted': 'live',
			'by-hand': null,
			'no-note': null,
			'no-source': null
		});
		expect(rows.find((r) => r.id === 'first')?.updated_at).toBe(1001);
		expect(await createRepos(old).notes.get('waw')).toEqual({
			id: 'waw',
			title: 'W',
			source: 'paste',
			text: 'text',
			created_at: 100,
			updated_at: 100,
			deleted_at: null
		});
	});

	it('rolls back a failing migration', async () => {
		const fresh = await openTestDb();
		MIGRATIONS.push('CREATE TABLE ok_table (x); THIS IS NOT SQL;');
		try {
			await expect(migrate(fresh)).rejects.toThrow();
		} finally {
			MIGRATIONS.pop();
		}
		const rows = await fresh.all("SELECT name FROM sqlite_master WHERE name = 'ok_table'");
		expect(rows).toEqual([]);
		expect(await createRepos(fresh).meta.get('schema_version')).toBe(String(SCHEMA_VERSION));
	});

	it('refuses a newer database', async () => {
		await repos.meta.set('schema_version', String(SCHEMA_VERSION + 1));
		await expect(migrate(db)).rejects.toThrow(/newer/);
	});
});

describe('cards', () => {
	it('creates with defaults and gets', async () => {
		const c = await repos.cards.create({ front: 'hola', back: 'hello' });
		expect(c).toMatchObject({
			front: 'hola',
			tags: [],
			created_at: 1000,
			updated_at: 1000,
			deleted_at: null
		});
		expect(await repos.cards.get(c.id)).toEqual(c);
	});

	it('updates fields and bumps updated_at only', async () => {
		const c = await repos.cards.create({ front: 'hola', back: 'hello', tags: ['a'] });
		clock = 2000;
		const u = await repos.cards.update(c.id, { back: 'hi', example: undefined });
		expect(u).toMatchObject({
			front: 'hola',
			back: 'hi',
			tags: ['a'],
			created_at: 1000,
			updated_at: 2000
		});
		expect(await repos.cards.get(c.id)).toEqual(u);
	});

	it('update returns null for missing or deleted cards', async () => {
		expect(await repos.cards.update('nope', { back: 'x' })).toBeNull();
		const c = await repos.cards.create({ front: 'a', back: 'b' });
		await repos.cards.softDelete(c.id);
		expect(await repos.cards.update(c.id, { back: 'x' })).toBeNull();
	});

	it('soft delete hides the card but keeps the row; restore brings it back', async () => {
		const c = await repos.cards.create({ front: 'a', back: 'b' });
		clock = 3000;
		expect(await repos.cards.softDelete(c.id)).toBe(true);
		expect(await repos.cards.softDelete(c.id)).toBe(false);
		expect(await repos.cards.get(c.id)).toBeNull();
		expect(await repos.cards.list()).toEqual([]);
		const raw = await db.all<{ deleted_at: number; updated_at: number }>(
			'SELECT deleted_at, updated_at FROM cards WHERE id = ?',
			[c.id]
		);
		expect(raw[0]).toEqual({ deleted_at: 3000, updated_at: 3000 });
		expect(await repos.cards.restore(c.id)).toBe(true);
		expect((await repos.cards.get(c.id))?.deleted_at).toBeNull();
	});

	it('lists newest first and pages', async () => {
		for (const f of ['one', 'two', 'three']) {
			clock += 10;
			await repos.cards.create({ front: f, back: f });
		}
		expect((await repos.cards.list()).map((c) => c.front)).toEqual(['three', 'two', 'one']);
		expect((await repos.cards.list({ limit: 2, offset: 1 })).map((c) => c.front)).toEqual([
			'two',
			'one'
		]);
	});

	it('searches front, back and example, ignoring case, and treats % and _ literally', async () => {
		await repos.cards.create({ front: 'Perro', back: 'dog' });
		await repos.cards.create({ front: 'gato', back: 'cat', example: 'El gato duerme' });
		await repos.cards.create({ front: '50%', back: 'half' });
		await repos.cards.create({ front: 'a_b', back: 'under' });
		const s = async (q: string) =>
			(await repos.cards.list({ search: q })).map((c) => c.front).sort();
		expect(await s('perro')).toEqual(['Perro']);
		expect(await s('CAT')).toEqual(['gato']);
		expect(await s('duerme')).toEqual(['gato']);
		expect(await s('%')).toEqual(['50%']);
		expect(await s('_')).toEqual(['a_b']);
		expect(await s('  ')).toHaveLength(4);
	});

	it('filters by tag and combines with search', async () => {
		await repos.cards.create({ front: 'a', back: 'x', tags: ['class-1', 'food'] });
		await repos.cards.create({ front: 'b', back: 'x', tags: ['class-2'] });
		await repos.cards.create({ front: 'c', back: 'y', tags: ['class-1'] });
		expect((await repos.cards.list({ tag: 'class-1' })).map((c) => c.front).sort()).toEqual([
			'a',
			'c'
		]);
		expect((await repos.cards.list({ tag: 'class-1', search: 'y' })).map((c) => c.front)).toEqual([
			'c'
		]);
		expect(await repos.cards.list({ tag: 'class' })).toEqual([]);
		expect(await repos.cards.tags()).toEqual(['class-1', 'class-2', 'food']);
	});

	it('stores accents and ñ', async () => {
		const c = await repos.cards.create({ front: 'niño', back: 'boy', example: '¿Cómo estás?' });
		expect(await repos.cards.get(c.id)).toMatchObject({ front: 'niño', example: '¿Cómo estás?' });
	});
});

describe('cards of a note', () => {
	it('lists live cards by note id, newest first, and an edit keeps the link', async () => {
		const a = await repos.cards.create({ front: 'a', back: 'a', source: 'Class', note_id: 'n1' });
		clock = 2000;
		const b = await repos.cards.create({ front: 'b', back: 'b', note_id: 'n1' });
		const gone = await repos.cards.create({ front: 'c', back: 'c', note_id: 'n1' });
		await repos.cards.softDelete(gone.id);
		await repos.cards.create({ front: 'd', back: 'd', source: 'Class' });
		await repos.cards.update(a.id, { source: 'My own words' });
		expect((await repos.cards.listByNote('n1')).map((c) => c.id)).toEqual([b.id, a.id]);
	});
});

describe('notes', () => {
	it('creates with defaults, gets, and updates', async () => {
		const n = await repos.notes.create({ title: 'Class 1', text: 'ser vs estar' });
		expect(n).toMatchObject({
			source: 'paste',
			created_at: 1000,
			deleted_at: null
		});
		expect(await repos.notes.get(n.id)).toEqual(n);
		clock = 2000;
		const u = await repos.notes.update(n.id, { title: 'Class 1b' });
		expect(u).toMatchObject({
			title: 'Class 1b',
			text: 'ser vs estar',
			updated_at: 2000
		});
		expect(await repos.notes.get(n.id)).toEqual(u);
		expect(await repos.notes.update('missing', { title: 'x' })).toBeNull();
	});

	it('soft deletes, lists newest first and finds the latest', async () => {
		expect(await repos.notes.latest()).toBeNull();
		const a = await repos.notes.create({ title: 'a', text: '1' });
		clock = 2000;
		const b = await repos.notes.create({
			title: 'b',
			text: '2',
			source: 'https://docs.google.com/x'
		});
		expect((await repos.notes.list()).map((n) => n.id)).toEqual([b.id, a.id]);
		expect((await repos.notes.latest())?.id).toBe(b.id);
		clock = 3000;
		expect(await repos.notes.softDelete(b.id)).toBe(true);
		expect(await repos.notes.softDelete(b.id)).toBe(false);
		expect(await repos.notes.get(b.id)).toBeNull();
		expect(await repos.notes.update(b.id, { title: 'z' })).toBeNull();
		expect((await repos.notes.list()).map((n) => n.id)).toEqual([a.id]);
		expect((await repos.notes.latest())?.id).toBe(a.id);
		const row = await db.all<{ deleted_at: number; updated_at: number }>(
			'SELECT * FROM notes WHERE id = ?',
			[b.id]
		);
		expect(row[0]).toMatchObject({ deleted_at: 3000, updated_at: 3000 });
	});
});

describe('topics', () => {
	it('creates many with parsed examples and lists by note', async () => {
		const note = await repos.notes.create({ title: 'n', text: 't' });
		const made = await repos.topics.createMany([
			{ name: 'Subjuntivo', summary: 'wishes', examples: ['Quiero que vengas'], note_id: note.id },
			{ name: 'Ser/estar' }
		]);
		expect(made).toHaveLength(2);
		expect(made[1]).toMatchObject({ summary: '', examples: [], note_id: null, created_at: 1000 });
		expect((await repos.topics.listByNote(note.id)).map((t) => t.name)).toEqual(['Subjuntivo']);
		expect((await repos.topics.listByNote(note.id))[0].examples).toEqual(['Quiero que vengas']);
		expect(await repos.topics.list()).toHaveLength(2);
		expect(await repos.topics.createMany([])).toEqual([]);
	});

	it('updates, soft deletes and hides deleted topics', async () => {
		const [t] = await repos.topics.createMany([{ name: 'a', examples: ['x'] }]);
		clock = 2000;
		const u = await repos.topics.update(t.id, { summary: 's', examples: ['x', 'y'] });
		expect(u).toMatchObject({ name: 'a', summary: 's', examples: ['x', 'y'], updated_at: 2000 });
		expect(await repos.topics.list()).toEqual([u]);
		expect(await repos.topics.softDelete(t.id)).toBe(true);
		expect(await repos.topics.softDelete(t.id)).toBe(false);
		expect(await repos.topics.update(t.id, { name: 'b' })).toBeNull();
		expect(await repos.topics.list()).toEqual([]);
	});
});

describe('writing attempts', () => {
	it('creates with parsed feedback, gets, and lists recent with a limit', async () => {
		const feedback = {
			corrected: 'Yo soy',
			ok: false,
			mistakes: [{ wrong: 'estoy', right: 'soy' }]
		};
		const a = await repos.writingAttempts.create({
			kind: 'fix',
			prompt: 'p',
			answer: 'Yo estoy',
			feedback
		});
		expect(a.feedback).toEqual(feedback);
		expect(await repos.writingAttempts.get(a.id)).toEqual(a);
		clock = 2000;
		const b = await repos.writingAttempts.create({ kind: 'free', prompt: 'q', answer: 'hola' });
		expect(b.feedback).toBeNull();
		expect((await repos.writingAttempts.get(b.id))?.feedback).toBeNull();
		expect((await repos.writingAttempts.list()).map((x) => x.id)).toEqual([b.id, a.id]);
		expect((await repos.writingAttempts.list(1)).map((x) => x.id)).toEqual([b.id]);
		expect(await repos.writingAttempts.get('missing')).toBeNull();
	});

	it('hides soft-deleted attempts', async () => {
		const a = await repos.writingAttempts.create({ kind: 'free', prompt: 'p', answer: 'a' });
		await db.run('UPDATE writing_attempts SET deleted_at = 5, updated_at = 5 WHERE id = ?', [a.id]);
		expect(await repos.writingAttempts.get(a.id)).toBeNull();
		expect(await repos.writingAttempts.list()).toEqual([]);
	});

	it('softDelete hides the attempt, keeps the row, and reports whether it changed anything', async () => {
		const a = await repos.writingAttempts.create({ kind: 'gap', prompt: 'p', answer: 'a' });
		const b = await repos.writingAttempts.create({ kind: 'free', prompt: 'q', answer: 'b' });
		clock = 3000;
		expect(await repos.writingAttempts.softDelete(a.id)).toBe(true);
		expect(await repos.writingAttempts.softDelete(a.id)).toBe(false);
		expect(await repos.writingAttempts.softDelete('missing')).toBe(false);
		expect(await repos.writingAttempts.get(a.id)).toBeNull();
		expect((await repos.writingAttempts.list()).map((x) => x.id)).toEqual([b.id]);
		const row = await db.all<{ deleted_at: number; updated_at: number }>(
			'SELECT deleted_at, updated_at FROM writing_attempts WHERE id = ?',
			[a.id]
		);
		expect(row).toEqual([{ deleted_at: 3000, updated_at: 3000 }]);
	});
});

describe('card state', () => {
	it('returns null, saves, and replaces', async () => {
		expect(await repos.cardState.get('c1', 'front')).toBeNull();
		const saved = await repos.cardState.save(state('c1'));
		expect(saved.updated_at).toBe(1000);
		expect(await repos.cardState.get('c1', 'front')).toEqual(saved);
		clock = 2000;
		await repos.cardState.save(state('c1', { reps: 2, last_review: null }));
		expect(await repos.cardState.get('c1', 'front')).toMatchObject({
			reps: 2,
			last_review: null,
			updated_at: 2000
		});
		expect(await db.all('SELECT 1 FROM card_state')).toHaveLength(1);
	});

	it('keeps the two sides of a card apart', async () => {
		const c = await repos.cards.create({ front: 'a', back: 'a' });
		await repos.cardState.save(state(c.id, { due: 100 }));
		await repos.cardState.save(state(c.id, { side: 'back', due: 200, reps: 9 }));
		expect(await repos.cardState.get(c.id, 'front')).toMatchObject({ due: 100, reps: 1 });
		expect(await repos.cardState.get(c.id, 'back')).toMatchObject({ due: 200, reps: 9 });
		expect((await repos.cardState.listDue(500, 'back')).map((s) => s.side)).toEqual(['back']);
		expect((await repos.cardState.listAll()).map((s) => s.side)).toEqual(['front', 'back']);
	});

	it('lists due states of live cards only', async () => {
		const a = await repos.cards.create({ front: 'a', back: 'a' });
		const b = await repos.cards.create({ front: 'b', back: 'b' });
		const c = await repos.cards.create({ front: 'c', back: 'c' });
		await repos.cardState.save(state(a.id, { due: 100 }));
		await repos.cardState.save(state(b.id, { due: 9000 }));
		await repos.cardState.save(state(c.id, { due: 50 }));
		await repos.cards.softDelete(c.id);
		expect((await repos.cardState.listDue(500, 'front')).map((s) => s.card_id)).toEqual([a.id]);
		expect(await repos.cardState.listAll()).toHaveLength(2);
	});
});

describe('review logs', () => {
	it('appends with generated id and device id, lists by card oldest first', async () => {
		await repos.reviewLogs.append(log('c1', { reviewed_at: 3000 }));
		const first = await repos.reviewLogs.append(log('c1', { reviewed_at: 2000, id: 'fixed' }));
		await repos.reviewLogs.append(log('c2'));
		expect(first.id).toBe('fixed');
		const list = await repos.reviewLogs.listByCard('c1');
		expect(list.map((l) => l.reviewed_at)).toEqual([2000, 3000]);
		expect(list.every((l) => l.device_id === 'dev-1')).toBe(true);
		expect(list[0]).toMatchObject({ rating: 3, duration_ms: 3500 });
	});

	it('rejects a duplicate id', async () => {
		await repos.reviewLogs.append(log('c1', { id: 'x' }));
		await expect(repos.reviewLogs.append(log('c1', { id: 'x' }))).rejects.toThrow();
	});

	it('lists a time range', async () => {
		await repos.reviewLogs.append(log('c1', { reviewed_at: 100 }));
		await repos.reviewLogs.append(log('c1', { reviewed_at: 200 }));
		await repos.reviewLogs.append(log('c1', { reviewed_at: 300 }));
		expect((await repos.reviewLogs.listBetween(200, 300)).map((l) => l.reviewed_at)).toEqual([200]);
	});
});

describe('settings and meta', () => {
	it('gets fallback, sets JSON values, overwrites, lists', async () => {
		expect(await repos.settings.get('newPerDay')).toBeUndefined();
		expect(await repos.settings.get('newPerDay', 20)).toBe(20);
		await repos.settings.set('newPerDay', 15);
		await repos.settings.set('prefs', { a: [1, 2], b: null });
		clock = 2000;
		await repos.settings.set('newPerDay', 30);
		expect(await repos.settings.get('newPerDay')).toBe(30);
		expect(await repos.settings.get('prefs')).toEqual({ a: [1, 2], b: null });
		expect(await repos.settings.list()).toEqual([
			{ key: 'newPerDay', value: 30, updated_at: 2000 },
			{ key: 'prefs', value: { a: [1, 2], b: null }, updated_at: 1000 }
		]);
	});

	it('meta get and set', async () => {
		expect(await repos.meta.get('missing')).toBeNull();
		await repos.meta.set('last_sync', '123');
		await repos.meta.set('last_sync', '456');
		expect(await repos.meta.get('last_sync')).toBe('456');
	});

	it('meta delete removes the row and ignores missing keys', async () => {
		await repos.meta.set('ai_api_key', 'sk-x');
		await repos.meta.delete('ai_api_key');
		expect(await repos.meta.get('ai_api_key')).toBeNull();
		await expect(repos.meta.delete('ai_api_key')).resolves.toBeUndefined();
		expect(await db.all("SELECT key FROM local_meta WHERE key = 'ai_api_key'")).toEqual([]);
	});
});

describe('transactions', () => {
	it('commits together', async () => {
		await db.transaction(async (tx) => {
			const r = createRepos(tx, { now: () => clock });
			const c = await r.cards.create({ front: 'a', back: 'b' }, 'c1');
			await r.cardState.save(state(c.id));
			await r.reviewLogs.append(log(c.id));
		});
		expect(await repos.cards.count()).toBe(1);
		expect(await repos.cardState.get('c1', 'front')).not.toBeNull();
		expect(await repos.reviewLogs.listByCard('c1')).toHaveLength(1);
	});

	it('rolls back on error', async () => {
		await expect(
			db.transaction(async (tx) => {
				await createRepos(tx).cards.create({ front: 'a', back: 'b' });
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		expect(await repos.cards.count()).toBe(0);
	});

	it('does not interleave other calls with an open transaction', async () => {
		const slow = db.transaction(async (tx) => {
			await createRepos(tx, { now: () => clock }).cards.create({ front: 'a', back: 'b' });
			await new Promise((r) => setTimeout(r, 20));
			throw new Error('abort');
		});
		const outside = repos.cards.count(); // queued behind the transaction
		await expect(slow).rejects.toThrow('abort');
		expect(await outside).toBe(0);
	});
});

describe('export and open from bytes', () => {
	it('round trips the whole database', async () => {
		const c = await repos.cards.create({ front: 'niño', back: 'boy', tags: ['t'] });
		await repos.cardState.save(state(c.id));
		await repos.reviewLogs.append(log(c.id));
		await repos.settings.set('level', 'B1');

		const bytes = await db.exportBytes();
		expect(new TextDecoder().decode(bytes.slice(0, 15))).toBe('SQLite format 3');

		const second = await openTestDbFromBytes(bytes);
		const r2 = createRepos(second);
		expect(await r2.cards.get(c.id)).toEqual(c);
		expect(await r2.cardState.get(c.id, 'front')).not.toBeNull();
		expect(await r2.reviewLogs.listByCard(c.id)).toHaveLength(1);
		expect(await r2.settings.get('level')).toBe('B1');

		// The copy is independent.
		await r2.cards.softDelete(c.id);
		expect(await repos.cards.get(c.id)).not.toBeNull();
	});

	it('migrates an older file when opened', async () => {
		const older = await (await openOldTestDb(1)).exportBytes();
		const upgraded = await openTestDbFromBytes(older);
		expect(await createRepos(upgraded).notes.list()).toEqual([]);
	});

	it('rejects bytes that are not a database', async () => {
		await expect(
			openTestDbFromBytes(new TextEncoder().encode('hello world'.repeat(50)))
		).rejects.toThrow();
	});
});

describe('conversations', () => {
	it('creates, appends, gets with ordered messages and lists newest first', async () => {
		const a = await repos.conversations.create({ topic_kind: 'vocab', title: 'A' }, 'c1');
		expect(a.summary).toBeNull();
		clock = 2_000;
		await repos.conversations.create({ topic_kind: 'custom', topic_ref: 'subjuntivo' }, 'c2');
		clock = 3_000;
		await repos.conversations.appendMessage('c1', { role: 'assistant', content: 'Hola' }, 'm2');
		clock = 2_500;
		await repos.conversations.appendMessage(
			'c1',
			{ role: 'user', content: 'Hi', via: 'voice' },
			'm1'
		);
		const got = await repos.conversations.get('c1');
		expect(got?.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
		expect(got?.messages[0].via).toBe('voice');
		expect(got?.messages[1].via).toBe('text');
		expect(got?.updated_at).toBe(2_500);
		expect((await repos.conversations.list()).map((c) => c.id)).toEqual(['c2', 'c1']);
		expect((await repos.conversations.get('c2'))?.topic_ref).toBe('subjuntivo');
	});

	it('renames and finishes with a summary', async () => {
		await repos.conversations.create({ topic_kind: 'checkin' }, 'c1');
		clock = 2_000;
		await repos.conversations.rename('c1', 'Check-in');
		await repos.conversations.finish('c1', { mistakes: [], next_steps: ['x'] });
		const c = await repos.conversations.get('c1');
		expect(c?.title).toBe('Check-in');
		expect(c?.summary).toEqual({ mistakes: [], next_steps: ['x'] });
		expect(c?.updated_at).toBe(2_000);
	});

	it('soft delete hides the conversation and its messages', async () => {
		await repos.conversations.create({ topic_kind: 'grammar', topic_ref: 't1' }, 'c1');
		await repos.conversations.appendMessage('c1', { role: 'user', content: 'x' }, 'm1');
		clock = 5_000;
		await repos.conversations.softDelete('c1');
		expect(await repos.conversations.get('c1')).toBeNull();
		expect(await repos.conversations.list()).toEqual([]);
		const rows = await db.all<{ deleted_at: number; updated_at: number }>(
			'SELECT deleted_at, updated_at FROM conversation_messages'
		);
		expect(rows).toEqual([{ deleted_at: 5_000, updated_at: 5_000 }]);
	});
});
