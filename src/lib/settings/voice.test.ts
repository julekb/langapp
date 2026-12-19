import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';
import { DEFAULT_VOICE_SETTINGS, getVoiceSettings, sanitizeVoice, setVoiceSetting } from './voice';

let db: Db;
let repos: Repos;

beforeEach(async () => {
	db = await openTestDb();
	repos = createRepos(db);
});

describe('sanitizeVoice', () => {
	it('keeps valid values', () => {
		expect(sanitizeVoice('speakReplies', false)).toBe(false);
		expect(sanitizeVoice('speechRate', 0.8)).toBe(0.8);
		expect(sanitizeVoice('speechRate', 1.2)).toBe(1.2);
		expect(sanitizeVoice('silenceMs', 1500)).toBe(1500);
		expect(sanitizeVoice('silenceMs', 3000)).toBe(3000);
	});

	it('falls back to the default for invalid values', () => {
		expect(sanitizeVoice('speakReplies', 'yes')).toBe(true);
		expect(sanitizeVoice('speechRate', '1.2')).toBe(1);
		expect(sanitizeVoice('speechRate', NaN)).toBe(1);
		expect(sanitizeVoice('silenceMs', 2500)).toBe(2000);
		expect(sanitizeVoice('silenceMs', '2000')).toBe(2000);
	});

	it('clamps speech rate to 0.7–1.3 and rounds to two decimals', () => {
		expect(sanitizeVoice('speechRate', 0.1)).toBe(0.7);
		expect(sanitizeVoice('speechRate', 5)).toBe(1.3);
		expect(sanitizeVoice('speechRate', 0.8567)).toBe(0.86);
	});
});

describe('getVoiceSettings and setVoiceSetting', () => {
	it('returns defaults when nothing is stored', async () => {
		expect(DEFAULT_VOICE_SETTINGS).toEqual({ speakReplies: true, speechRate: 1, silenceMs: 2000 });
		expect(await getVoiceSettings(repos)).toEqual(DEFAULT_VOICE_SETTINGS);
	});

	it('saves a value and reads it back', async () => {
		expect(await setVoiceSetting(repos, 'speakReplies', false)).toBe(false);
		expect(await setVoiceSetting(repos, 'speechRate', 1.2)).toBe(1.2);
		expect(await setVoiceSetting(repos, 'silenceMs', 3000)).toBe(3000);
		expect(await getVoiceSettings(repos)).toEqual({
			speakReplies: false,
			speechRate: 1.2,
			silenceMs: 3000
		});
	});

	it('stores the clean value, not the raw input', async () => {
		expect(await setVoiceSetting(repos, 'speechRate', 9)).toBe(1.3);
		expect(await repos.settings.get('voice.speechRate')).toBe(1.3);
		expect(await setVoiceSetting(repos, 'silenceMs', 999)).toBe(2000);
		expect(await getVoiceSettings(repos)).toMatchObject({ speechRate: 1.3, silenceMs: 2000 });
	});

	it('sanitizes values already stored by hand', async () => {
		await repos.settings.set('voice.speechRate', 0.2);
		await repos.settings.set('voice.silenceMs', 'soon');
		expect(await getVoiceSettings(repos)).toMatchObject({ speechRate: 0.7, silenceMs: 2000 });
	});
});
