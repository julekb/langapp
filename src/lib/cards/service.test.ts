import { describe, expect, it } from 'vitest';
import { formatDue, parseTags } from './service';

const DAY = 86_400_000;
const now = new Date(2026, 11, 18, 12).getTime();

describe('parseTags', () => {
	it('trims, drops empties and duplicates', () => {
		expect(parseTags(' clase 16 dic, ,verbos,verbos ')).toEqual(['clase 16 dic', 'verbos']);
		expect(parseTags('')).toEqual([]);
	});
});

describe('formatDue', () => {
	it('labels new cards', () => {
		expect(formatDue({ due: now, isNew: true }, now)).toBe('New');
	});
	it('labels by calendar day', () => {
		expect(formatDue({ due: now - DAY, isNew: false }, now)).toBe('Today');
		expect(formatDue({ due: now + 2 * 3_600_000, isNew: false }, now)).toBe('Today');
		expect(formatDue({ due: now + DAY, isNew: false }, now)).toBe('Tomorrow');
		expect(formatDue({ due: now + 4 * DAY, isNew: false }, now)).toBe('In 4 days');
		expect(formatDue({ due: now + 90 * DAY, isNew: false }, now)).toBe('In 3 mo');
	});
});
