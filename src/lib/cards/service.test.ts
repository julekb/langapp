import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';
import { writeSetting } from '../settings/index';

let db: Db;
let repos: Repos;
vi.mock('#lib/db/index.js', async (orig) => ({
	...(await orig<typeof import('#lib/db/index.js')>()),
	getRepos: async () => repos,
	openMainDb: async () => db
}));

const { createCard, dueCount, formatDue, parseTags } = await import('./service');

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

describe('dueCount', () => {
	beforeEach(async () => {
		db = await openTestDb();
		repos = createRepos(db);
		for (let i = 0; i < 5; i++) await createCard({ front: `f${i}`, back: `b${i}` }, now - DAY);
	});

	it('uses the New cards per day setting from Settings', async () => {
		expect(await dueCount(now)).toBe(5);
		await writeSetting(repos, 'newPerDay', 2);
		expect(await dueCount(now)).toBe(2);
	});
});
