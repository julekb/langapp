import { describe, expect, it } from 'vitest';
import { openTestDb } from '../db/testing';
import { createRepos } from '../db/repos';
import { detectDelimiter, parseDelimited, toCsv } from './csv';
import { existingFronts } from '../cards/add';
import { cardsToCsv } from './export';
import { buildPreview, guessMapping, looksLikeHeader, saveImport } from './import';

describe('parseDelimited', () => {
	it('parses plain CSV', () => {
		expect(parseDelimited('a,b\nc,d\n')).toEqual([
			['a', 'b'],
			['c', 'd']
		]);
	});

	it('handles quotes, commas inside fields, doubled quotes and line breaks', () => {
		const text = 'front,back\r\n"hola, amigo","say ""hi""\nthere"\r\nfin,end';
		expect(parseDelimited(text)).toEqual([
			['front', 'back'],
			['hola, amigo', 'say "hi"\nthere'],
			['fin', 'end']
		]);
	});

	it('keeps accents, ñ and a BOM does not leak into the first cell', () => {
		const rows = parseDelimited('\ufeffniño\tboy\nañó\tyear\nqué\twhat');
		expect(rows).toEqual([
			['niño', 'boy'],
			['añó', 'year'],
			['qué', 'what']
		]);
	});

	it('detects tab and semicolon delimiters, ignoring quoted ones', () => {
		expect(detectDelimiter('a\tb,c\n')).toBe('\t');
		expect(detectDelimiter('a;b;c\n')).toBe(';');
		expect(detectDelimiter('"a;b;c",d\n')).toBe(',');
		expect(detectDelimiter('single')).toBe(',');
	});

	it('drops blank lines and keeps empty cells', () => {
		expect(parseDelimited('a,,c\n\n  \n,,\nd,e,f')).toEqual([
			['a', '', 'c'],
			['', '', ''],
			['d', 'e', 'f']
		]);
	});

	it('round trips through toCsv', () => {
		const rows = [
			['hola, mundo', 'say "hi"'],
			['línea\ndos', ' padded '],
			['niño', '']
		];
		expect(parseDelimited(toCsv(rows), ',')).toEqual(rows);
	});
});

describe('import preview', () => {
	const none: string[] = [];

	it('guesses a mapping from header names', () => {
		const rows = [
			['Word', 'Meaning', 'Example', 'Junk'],
			['hola', 'hello', 'Hola!', 'x']
		];
		expect(looksLikeHeader(rows)).toBe(true);
		expect(guessMapping(rows, true)).toEqual(['front', 'back', 'example', null]);
	});

	it('maps by position without a header', () => {
		const rows = [['hola', 'hello', 'interj']];
		expect(looksLikeHeader(rows)).toBe(false);
		expect(guessMapping(rows, false).slice(0, 3)).toEqual(['front', 'back', 'part_of_speech']);
	});

	it('reports rows to skip and counts rows', () => {
		const rows = [
			['front', 'back'],
			['hola', 'hello'],
			['', 'orphan'],
			['gato', ''],
			['', ''],
			['niño', 'boy']
		];
		const p = buildPreview(rows, {
			hasHeader: true,
			mapping: ['front', 'back'],
			existingFronts: none
		});
		expect(p.cards.map((c) => c.front)).toEqual(['hola', 'niño']);
		expect(p.invalid).toEqual([
			{ row: 3, reason: 'missing front' },
			{ row: 4, reason: 'missing back' }
		]);
		expect(p.totalRows).toBe(4);
	});

	it('skips duplicates ignoring case and extra spaces, keeping accents', () => {
		const rows = [
			['hola', 'a'],
			[' hola ', 'b'],
			['Hola', 'c'],
			['esta', 'd'],
			['está', 'e'],
			['existe', 'f']
		];
		const p = buildPreview(rows, {
			hasHeader: false,
			mapping: ['front', 'back'],
			existingFronts: ['existe']
		});
		expect(p.cards.map((c) => c.front)).toEqual(['hola', 'esta', 'está']);
		expect(p.duplicates).toBe(3);
	});

	it('adds the import tag and splits a tags column', () => {
		const p = buildPreview([['hola', 'hello', 'a; b']], {
			hasHeader: false,
			mapping: ['front', 'back', 'tags'],
			existingFronts: none,
			tag: ' class-2026-12-16 '
		});
		expect(p.cards[0].tags).toEqual(['a', 'b', 'class-2026-12-16']);
	});

	it('ignores unmapped columns and tolerates short rows', () => {
		const p = buildPreview(
			[
				['x', 'hola', 'hello'],
				['y', 'solo']
			],
			{ hasHeader: false, mapping: [null, 'front', 'back'], existingFronts: none }
		);
		expect(p.cards).toHaveLength(1);
		expect(p.invalid).toEqual([{ row: 2, reason: 'missing back' }]);
	});
});

describe('saving an import', () => {
	it('creates cards with initial states and finds them as duplicates next time', async () => {
		const db = await openTestDb();
		const rows = parseDelimited('front,back\nniño,boy\nñandú,rhea\n');
		const opts = { hasHeader: true, mapping: guessMapping(rows, true) };
		const first = buildPreview(rows, { ...opts, existingFronts: await existingFronts(db) });
		expect(await saveImport(db, first.cards, () => 1000)).toBe(2);

		const repos = createRepos(db);
		expect((await repos.cards.list()).map((c) => c.front).sort()).toEqual(['niño', 'ñandú']);
		const states = await repos.cardState.listAll();
		expect(states).toHaveLength(2);
		expect(states.every((s) => s.state === 0 && s.due === 1000)).toBe(true);

		const second = buildPreview(rows, { ...opts, existingFronts: await existingFronts(db) });
		expect(second.cards).toHaveLength(0);
		expect(second.duplicates).toBe(2);
	});

	it('does not count soft-deleted cards as duplicates', async () => {
		const db = await openTestDb();
		const repos = createRepos(db);
		const c = await repos.cards.create({ front: 'hola', back: 'hello' });
		await repos.cards.softDelete(c.id);
		expect(await existingFronts(db)).toEqual([]);
	});
});

describe('cardsToCsv', () => {
	it('exports cards as CSV that imports back to the same cards', async () => {
		const db = await openTestDb();
		const repos = createRepos(db);
		await repos.cards.create({
			front: 'niño, niña',
			back: 'child "kid"',
			part_of_speech: 'noun',
			example: 'El niño\njuega.',
			tags: ['a', 'b']
		});
		const gone = await repos.cards.create({ front: 'adiós', back: 'bye' });
		await repos.cards.softDelete(gone.id);

		const csv = await cardsToCsv(db);
		const rows = parseDelimited(csv);
		expect(rows[0][0]).toBe('front');
		const p = buildPreview(rows, {
			hasHeader: looksLikeHeader(rows),
			mapping: guessMapping(rows, true),
			existingFronts: []
		});
		expect(p.cards).toEqual([
			{
				front: 'niño, niña',
				back: 'child "kid"',
				part_of_speech: 'noun',
				pronunciation: '',
				example: 'El niño\njuega.',
				source: '',
				tags: ['a', 'b']
			}
		]);
	});
});
