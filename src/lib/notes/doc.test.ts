import { describe, expect, it } from 'vitest';
import { joinNotesText, noteSourceFor } from './doc';

describe('noteSourceFor', () => {
	it('uses the doc link when there is one', () => {
		expect(noteSourceFor('  https://docs.google.com/document/d/x/edit  ')).toBe(
			'https://docs.google.com/document/d/x/edit'
		);
	});
	it('falls back to paste without a link', () => {
		expect(noteSourceFor(null)).toBe('paste');
		expect(noteSourceFor(undefined)).toBe('paste');
		expect(noteSourceFor('   ')).toBe('paste');
	});
});

describe('joinNotesText', () => {
	it('replaces an empty box with the fetched text', () => {
		expect(joinNotesText('  ', '\nHola\n')).toBe('Hola');
	});
	it('keeps existing text and separates it with a blank line', () => {
		expect(joinNotesText('la casa\n', 'el perro')).toBe('la casa\n\nel perro');
	});
	it('keeps existing text when the doc is empty', () => {
		expect(joinNotesText('la casa', '  ')).toBe('la casa');
	});
});
