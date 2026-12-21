import { describe, expect, it } from 'vitest';
import { splitReply } from './corrections';

const one = '[[yo quiere => yo quiero]]\n¡Muy bien! ¿Y para beber?';
const pizza = { wrong: 'yo quiere', right: 'yo quiero' };

describe('splitReply', () => {
	it('leaves a reply without marks exactly as it is', () => {
		const text = 'Hola.  ¿Qué tal?\n\n\nMuy [bien] => sí. ';
		expect(splitReply(text)).toEqual({ corrections: [], text });
		expect(splitReply('')).toEqual({ corrections: [], text: '' });
	});

	it('reads one and two corrections', () => {
		expect(splitReply(one)).toEqual({ corrections: [pizza], text: '¡Muy bien! ¿Y para beber?' });
		expect(splitReply('[[yo quiere => yo quiero]]\n[[la agua => el agua]]\n\nVale.')).toEqual({
			corrections: [pizza, { wrong: 'la agua', right: 'el agua' }],
			text: 'Vale.'
		});
	});

	it('accepts marks on one line, inside the text, and with other arrows or quotes', () => {
		expect(splitReply('[["yo quiere" → "yo quiero"]] Vale.')).toEqual({
			corrections: [pizza],
			text: 'Vale.'
		});
		expect(splitReply('Vale. [[yo quiere->yo quiero]] ¿Y tú?')).toEqual({
			corrections: [pizza],
			text: 'Vale. ¿Y tú?'
		});
	});

	it('never shows a broken mark and keeps the reply', () => {
		const text = '¡Muy bien!';
		// Not closed, closed with one bracket.
		expect(splitReply(`[[yo quiere => yo quiero\n${text}`)).toEqual({ corrections: [pizza], text });
		expect(splitReply(`[[yo quiere => yo quiero]\n${text}`)).toEqual({
			corrections: [pizza],
			text
		});
		expect(splitReply(`[[yo quiere => yo quiero] ${text}`)).toEqual({ corrections: [pizza], text });
		// No arrow, an empty side, nothing changed, too many arrows, no opening.
		for (const mark of [
			'[[yo quiere]]',
			'[[yo =>]]',
			'[[=> yo]]',
			'[[yo => yo]]',
			'[[a => b => c]]'
		])
			expect(splitReply(`${mark}\n${text}`)).toEqual({ corrections: [], text });
		expect(splitReply(`]] ${text}`)).toEqual({ corrections: [], text });
	});

	it('keeps a long reply that follows an unclosed mark on the same line', () => {
		const long = '¡Muy bien! '.repeat(20).trim();
		const out = splitReply(`[[yo quiere => yo quiero ${long}`);
		expect(out.text).toContain(long);
		expect(out.text).not.toMatch(/\[\[|=>/);
	});

	it('drops a mark cut off by Stop', () => {
		expect(splitReply('[[yo quiere => yo qu')).toEqual({ corrections: [], text: '' });
	});

	it('shows no part of a mark at any point while streaming', () => {
		const raw = `[[yo quiere => yo quiero]]\n[[la agua => el agua]]\nVale. ¿Algo más?`;
		for (let i = 0; i <= raw.length; i++) {
			const { corrections, text } = splitReply(raw.slice(0, i), true);
			expect('Vale. ¿Algo más?'.startsWith(text)).toBe(true);
			// Only whole corrections, never half a word.
			expect([pizza, { wrong: 'la agua', right: 'el agua' }].slice(0, corrections.length)).toEqual(
				corrections
			);
		}
	});
});
