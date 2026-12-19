import { afterEach, describe, expect, it } from 'vitest';
import { audioForListening, audioForSpeaking, audioSessionSupported } from './audio-session';

const nav = globalThis.navigator as Navigator & { audioSession?: { type: string } };

describe('audio session', () => {
	afterEach(() => {
		delete nav.audioSession;
	});

	it('does nothing where the browser has no audioSession', () => {
		expect(audioSessionSupported()).toBe(false);
		expect(() => audioForSpeaking()).not.toThrow();
	});

	it('switches to playback to speak and play-and-record to listen', () => {
		nav.audioSession = { type: 'auto' };
		audioForSpeaking();
		expect(nav.audioSession.type).toBe('playback');
		audioForListening();
		expect(nav.audioSession.type).toBe('play-and-record');
	});
});
