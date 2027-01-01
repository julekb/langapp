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

const { countCards, createCard, dueCount, formatDue, listCardRows, parseTags } =
	await import('./service');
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

	it('marks as due the same cards as the review queue, and never a new one', async () => {
		const session = await todayQueue(db, now);
		await gradeItem(db, session[0], 1, now, 0); // due again within minutes
		await gradeItem(db, session[1], 4, now, 0); // due in days

		const later = now + 3_600_000;
		const rows = await listCardRows('', '', later);
		const due = rows.filter((r) => r.isDue).map((r) => r.card.front);
		const queued = (await todayQueue(db, later)).filter((i) => i.state.state !== 0);
		expect(due).toEqual(queued.map((i) => i.card.front));
		expect(due).toEqual([session[0].card.front]);
		expect(rows.filter((r) => r.isNew)).toHaveLength(3);
		expect(await countCards()).toBe(5);
	});

	it('uses the New cards per day setting from Settings', async () => {
		// Mixed asks each new card in both directions.
		expect(await dueCount(now)).toBe(10);
		await writeSetting(repos, 'newPerDay', 2);
		expect(await dueCount(now)).toBe(4);
	});

	it('matches the review session, with a card without state and the daily new limit', async () => {
		await writeSetting(repos, 'reviewDirection', 'front');
		await repos.cards.create({ front: 'no state', back: 'x' });
		const both = async () => {
			const session = await todayQueue(db, now);
			expect(await dueCount(now)).toBe(session.length);
			return session;
		};
		expect(await both()).toHaveLength(6);

		await writeSetting(repos, 'newPerDay', 3);
		const first = (await both()).find((i) => i.card.front !== 'no state')!;
		await gradeItem(db, first, 4, now, 0);
		// One of today's three new cards is used up.
		expect(await both()).toHaveLength(2);

		await writeSetting(repos, 'newPerDay', 20);
		expect((await both()).map((i) => i.card.front)).toContain('no state');
	});
});
