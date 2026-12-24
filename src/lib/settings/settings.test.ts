import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';
import { DEFAULT_SETTINGS, readSettings, sanitize, writeSetting } from './index';

let db: Db;
let repos: Repos;

beforeEach(async () => {
	db = await openTestDb();
	repos = createRepos(db);
});

describe('sanitize', () => {
	it('keeps valid values', () => {
		expect(sanitize('level', 'B2')).toBe('B2');
		expect(sanitize('newPerDay', 0)).toBe(0);
		expect(sanitize('newPerDay', 200)).toBe(200);
		expect(sanitize('nativeLanguage', 'pl')).toBe('pl');
		expect(sanitize('retention', 0.85)).toBe(0.85);
		expect(sanitize('reviewDirection', 'mixed')).toBe('mixed');
	});

	it('falls back to the default for invalid values', () => {
		expect(sanitize('level', 'Z9')).toBe('A1');
		expect(sanitize('language', 'fr-FR')).toBe('es-ES');
		expect(sanitize('nativeLanguage', 42)).toBe('en');
		expect(sanitize('newPerDay', 1.5)).toBe(20);
		expect(sanitize('newPerDay', 201)).toBe(20);
		expect(sanitize('newPerDay', '10')).toBe(20);
		expect(sanitize('retention', NaN)).toBe(0.9);
		expect(sanitize('reviewDirection', 'up')).toBe('front');
	});

	it('clamps retention to 0.80–0.97 and rounds to two decimals', () => {
		expect(sanitize('retention', 0.5)).toBe(0.8);
		expect(sanitize('retention', 0.99)).toBe(0.97);
		expect(sanitize('retention', 0.8567)).toBe(0.86);
	});
});

describe('readSettings and writeSetting', () => {
	it('returns defaults when nothing is stored', async () => {
		expect(await readSettings(repos)).toEqual(DEFAULT_SETTINGS);
	});

	it('saves a value and reads it back', async () => {
		expect(await writeSetting(repos, 'newPerDay', 15)).toBe(15);
		expect(await writeSetting(repos, 'level', 'C1')).toBe('C1');
		const s = await readSettings(repos);
		expect(s.newPerDay).toBe(15);
		expect(s.level).toBe('C1');
		expect(s.retention).toBe(0.9);
	});

	it('stores the clean value, not the raw input', async () => {
		await writeSetting(repos, 'retention', 0.1);
		expect(await repos.settings.get('retention')).toBe(0.8);
		expect(await readSettings(repos)).toMatchObject({ retention: 0.8 });
	});
});
