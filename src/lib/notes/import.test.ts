import { describe, expect, it } from 'vitest';
import { validateJson } from '#lib/ai/index.js';
import {
	NOTES_IMPORT_SCHEMA,
	buildNotesImportMessage,
	buildNotesImportSystem,
	formatClassDate,
	parseClassDate
} from './import';

describe('buildNotesImportSystem', () => {
	it('names the native and target language and the JSON shape', () => {
		const s = buildNotesImportSystem({ nativeLanguage: 'pl', level: 'A2' });
		expect(s).toContain('Polish (pl)');
		expect(s).toContain('Spanish (Spain) (es-ES)');
		expect(s).toContain('A2');
		for (const k of ['title', 'words', 'part_of_speech', 'topics', 'examples']) {
			expect(s).toContain(k);
		}
	});
});

describe('buildNotesImportMessage', () => {
	it('wraps trimmed notes', () => {
		expect(buildNotesImportMessage('  hola \n')).toBe('Class notes:\n\nhola');
	});
});

describe('schema', () => {
	it('accepts a valid result and rejects a missing field', () => {
		const ok = { title: 't', words: [], topics: [] };
		expect(() => validateJson(ok, NOTES_IMPORT_SCHEMA)).not.toThrow();
		expect(() => validateJson({ title: 't', words: [] }, NOTES_IMPORT_SCHEMA)).toThrow();
	});
});

describe('class date', () => {
	it('round-trips', () => {
		const ms = parseClassDate('2026-12-16')!;
		expect(formatClassDate(ms)).toBe('2026-12-16');
		expect(parseClassDate('')).toBeNull();
		expect(parseClassDate('nope')).toBeNull();
	});
});
