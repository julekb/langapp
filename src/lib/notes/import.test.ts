import { describe, expect, it } from 'vitest';
import { validateJson } from '#lib/ai/index.js';
import {
	NOTES_IMPORT_SCHEMA,
	buildNotesImportMessage,
	buildNotesImportSystem,
	formatClassDate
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

	it('adds the extra instructions only when there are some', () => {
		const base = buildNotesImportSystem({ nativeLanguage: 'pl' });
		expect(buildNotesImportSystem({ nativeLanguage: 'pl', instructions: '  ' })).toBe(base);
		const s = buildNotesImportSystem({ nativeLanguage: 'pl', instructions: ' Only verbs \n' });
		expect(s.startsWith(base)).toBe(true);
		expect(s.endsWith('\nOnly verbs')).toBe(true);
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
	it('formats the date of older notes', () => {
		expect(formatClassDate(new Date(2026, 11, 16).getTime())).toBe('2026-12-16');
	});
});
