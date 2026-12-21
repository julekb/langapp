import { describe, expect, it } from 'vitest';
import { conversationSub, languageLabel, summarizeQueue, writingSub } from './summary';

describe('summarizeQueue', () => {
	it('is done with no cards', () => {
		expect(summarizeQueue(0)).toEqual({ count: 0, minutes: 0, done: true });
	});

	it('estimates at least one minute for a few cards', () => {
		expect(summarizeQueue(1)).toEqual({ count: 1, minutes: 1, done: false });
	});

	it('rounds the estimate up from 20 seconds per card', () => {
		// 24 cards x 20 s = 480 s = 8 min
		expect(summarizeQueue(24).minutes).toBe(8);
		// 10 cards x 20 s = 200 s = 3.33 min, so 4
		expect(summarizeQueue(10).minutes).toBe(4);
	});
});

describe('languageLabel', () => {
	it('names the language and level', () => {
		expect(languageLabel('es-ES', 'B1')).toBe('Spanish · B1');
	});

	it('falls back to the code for an unknown language', () => {
		expect(languageLabel('xx', 'A1')).toBe('xx · A1');
	});
});

describe('writingSub', () => {
	const fb = (ok: boolean, n: number) => ({
		ok,
		corrected: '',
		tip: '',
		mistakes: Array.from({ length: n }, () => ({ wrong: 'a', right: 'b', explanation: '' }))
	});

	it('describes the exercise when there is no earlier correction', () => {
		expect(writingSub(null)).toBe('Short exercise with corrections');
		expect(writingSub(fb(false, 0))).toBe('Short exercise with corrections');
	});

	it('says how the last one went', () => {
		expect(writingSub(fb(true, 0))).toBe('Last time: correct');
		expect(writingSub(fb(false, 1))).toBe('Last time: 1 mistake');
		expect(writingSub(fb(false, 2))).toBe('Last time: 2 mistakes');
	});
});

describe('conversationSub', () => {
	it('invites practice when there is nothing to continue', () => {
		expect(conversationSub(null)).toBe('Practice speaking');
	});

	it('names the open conversation', () => {
		expect(conversationSub({ title: 'Ordering food' })).toBe('Continue “Ordering food”');
		expect(conversationSub({ title: '  ' })).toBe('Continue your conversation');
	});
});
