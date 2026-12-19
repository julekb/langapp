import { describe, expect, it } from 'vitest';
import type { Note, Topic } from '#lib/db/types.js';
import { noteBlock, talkTopicQuery, writeTopicQuery } from './notes-block';

const base = { created_at: 1, updated_at: 1, deleted_at: null };

const note = (title: string): Note => ({
	id: 'n1',
	title,
	source: 'paste',
	text: '',
	class_date: null,
	...base
});

const topic = (id: string, name: string): Topic => ({
	id,
	name,
	summary: '',
	examples: [],
	note_id: 'n1',
	...base
});

describe('noteBlock', () => {
	it('is null when there is no note, so the block is hidden', () => {
		expect(noteBlock(null, [])).toBeNull();
	});

	it('gives the title and one entry per topic', () => {
		const block = noteBlock(note('Clase del 16 de diciembre'), [
			topic('t1', 'Ser vs estar'),
			topic('t 2', 'Subjuntivo')
		]);
		expect(block).toEqual({
			title: 'Clase del 16 de diciembre',
			topics: [
				{ id: 't1', name: 'Ser vs estar' },
				{ id: 't 2', name: 'Subjuntivo' }
			]
		});
	});

	it('keeps the block with an empty topic list when the note has no topics', () => {
		expect(noteBlock(note('Hola'), [])?.topics).toEqual([]);
	});

	it('falls back to a placeholder for a blank title', () => {
		expect(noteBlock(note('   '), [])?.title).toBe('Untitled note');
	});
});

describe('writeTopicQuery', () => {
	it('encodes the topic id', () => {
		expect(writeTopicQuery('a&b')).toBe('?topic=a%26b');
	});
});

describe('topic queries', () => {
	it('builds the Write and Talk preselect query strings', () => {
		expect(writeTopicQuery('a b')).toBe('?topic=a%20b');
		expect(talkTopicQuery('a b')).toBe('?topic=a%20b');
	});
});
