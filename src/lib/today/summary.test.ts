import { describe, expect, it } from 'vitest';
import { conversationSub, formatToday, languageLabel, summarizeQueue } from './summary';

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

describe('formatToday', () => {
	it('gives weekday, day and month', () => {
		// 18 Dec 2026 is a Friday (local time, midday to avoid timezone edges).
		const noon = new Date(2026, 11, 18, 12).getTime();
		expect(formatToday(noon, 'en-GB')).toBe('Friday 18 December');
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

describe('conversationSub', () => {
	it('invites practice when there are no conversations yet', () => {
		expect(conversationSub(0)).toBe('Practice speaking');
	});

	it('counts past conversations', () => {
		expect(conversationSub(1)).toBe('1 conversation');
		expect(conversationSub(4)).toBe('4 conversations');
	});
});
