import { describe, expect, it } from 'vitest';
import { compareSpeech, tokenize } from './compare';
import { pickVoice } from './synthesis';

describe('tokenize', () => {
	it('lower-cases and drops punctuation but keeps accents and ñ', () => {
		expect(tokenize('  ¡Está el NIÑO, aquí! ')).toEqual(['está', 'el', 'niño', 'aquí']);
	});
	it('handles empty input', () => {
		expect(tokenize(' ¿? ')).toEqual([]);
	});
});

describe('compareSpeech', () => {
	it('matches ignoring case and punctuation', () => {
		const r = compareSpeech('Hola.', 'hola');
		expect(r.exact).toBe(true);
		expect(r.expected).toEqual([{ word: 'hola', ok: true }]);
	});
	it('treats a missing accent as different', () => {
		const r = compareSpeech('está', 'esta');
		expect(r.exact).toBe(false);
		expect(r.expected).toEqual([{ word: 'está', ok: false }]);
		expect(r.extra).toEqual(['esta']);
	});
	it('marks only the differing words in a phrase', () => {
		const r = compareSpeech('el gato negro', 'el gata negro');
		expect(r.expected.map((m) => m.ok)).toEqual([true, false, true]);
		expect(r.extra).toEqual(['gata']);
	});
	it('reports missing and extra words', () => {
		const r = compareSpeech('buenos días', 'buenos');
		expect(r.expected.map((m) => m.ok)).toEqual([true, false]);
		const r2 = compareSpeech('hola', 'hola amigo');
		expect(r2.exact).toBe(false);
		expect(r2.extra).toEqual(['amigo']);
	});
	it('counts repeated words', () => {
		const r = compareSpeech('no no', 'no');
		expect(r.expected.map((m) => m.ok)).toEqual([true, false]);
	});
});

const voice = (lang: string, localService: boolean, name = lang) =>
	({ lang, localService, name }) as SpeechSynthesisVoice;

describe('pickVoice', () => {
	it('prefers a local exact-language voice', () => {
		const v = pickVoice(
			[voice('es-MX', true, 'mx'), voice('es-ES', false, 'remote'), voice('es-ES', true, 'local')],
			'es-ES'
		);
		expect(v?.name).toBe('local');
	});
	it('falls back to any es-* voice', () => {
		expect(pickVoice([voice('en-US', true), voice('es_MX', false)], 'es-ES')?.lang).toBe('es_MX');
	});
	it('returns null when none match', () => {
		expect(pickVoice([voice('en-US', true)], 'es-ES')).toBeNull();
	});
});
