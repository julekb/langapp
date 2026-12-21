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
const { gradeItem, todayQueue } = await import('../review/session');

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

	it('matches the review session, with a card without state and the daily new limit', async () => {
		await repos.cards.create({ front: 'no state', back: 'x' });
		const both = async () => {
			const session = await todayQueue(db, now);
			expect(await dueCount(now)).toBe(session.length);
			return session;
		};
		expect(await both()).toHaveLength(6);

		await writeSetting(repos, 'newPerDay', 3);
		const [first] = await both();
		await gradeItem(db, first, 4, now, 0);
		// One of today's three new cards is used up.
		expect(await both()).toHaveLength(2);

		await writeSetting(repos, 'newPerDay', 20);
		expect((await both()).map((i) => i.card.front)).toContain('no state');
	});
});
