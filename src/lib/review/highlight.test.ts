import { describe, expect, it } from 'vitest';
import { highlightWord } from './highlight.js';

const bold = (example: string, front: string) =>
	highlightWord(example, front)
		.filter((p) => p.bold)
		.map((p) => p.text);

describe('highlightWord', () => {
	it('marks the word without its article and keeps the whole text', () => {
		const parts = highlightWord('¿Nos trae la cuenta, por favor?', 'la cuenta');
		expect(parts).toEqual([
			{ text: '¿Nos trae la ', bold: false },
			{ text: 'cuenta', bold: true },
			{ text: ', por favor?', bold: false }
		]);
	});

	it('ignores case, marks every occurrence and matches phrases', () => {
		expect(bold('Casa grande, casa pequeña.', 'casa')).toEqual(['Casa', 'casa']);
		expect(bold('Hoy tengo que irme.', 'tener que')).toEqual([]);
		expect(bold('Hay que tener  que ver.', 'tener que')).toEqual(['tener  que']);
		expect(bold('¿Qué tal? Bien.', '¿Qué tal?')).toEqual(['Qué tal']);
	});

	it('only marks whole words and keeps accents apart', () => {
		expect(bold('El casado.', 'casa')).toEqual([]);
		expect(bold('Sí, claro.', 'si')).toEqual([]);
		expect(bold('El año pasado.', 'año')).toEqual(['año']);
	});

	it('leaves the example plain when the word is missing or empty', () => {
		expect(highlightWord('Ejemplo (1).', 'palabra (1')).toEqual([
			{ text: 'Ejemplo (1).', bold: false }
		]);
		expect(highlightWord('Algo.', '...')).toEqual([{ text: 'Algo.', bold: false }]);
	});
});
