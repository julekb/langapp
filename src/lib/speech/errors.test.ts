import { describe, expect, it } from 'vitest';
import { describeSpeechError } from './errors';

describe('describeSpeechError', () => {
	it('stays quiet for no-speech and aborted', () => {
		expect(describeSpeechError('no-speech')).toBeNull();
		expect(describeSpeechError('aborted')).toBeNull();
	});
	it('explains permission, mic and network problems', () => {
		expect(describeSpeechError('not-allowed')).toMatch(/blocked/);
		expect(describeSpeechError('audio-capture')).toMatch(/microphone/);
		expect(describeSpeechError('network')).toMatch(/internet/);
	});
	it('has a fallback', () => {
		expect(describeSpeechError('weird')).toMatch(/Could not hear/);
	});
});
