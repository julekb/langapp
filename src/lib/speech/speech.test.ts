import { describe, expect, it } from 'vitest';
import { pickVoice } from './synthesis';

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
