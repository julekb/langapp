import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	NUDGE_SNOOZE_MS,
	STALE_SYNC_MS,
	ago,
	shouldNudgeInstall,
	storageStatus,
	storageWarning,
	type StorageFacts
} from './status';
import { requestPersistence } from './browser';

const NOW = 1_800_000_000_000;
const facts = (f: Partial<StorageFacts> = {}): StorageFacts => ({
	storage: 'opfs',
	persisted: true,
	lastSyncedAt: NOW - 60 * 60_000,
	googleOn: true,
	now: NOW,
	...f
});

describe('storageStatus', () => {
	it('describes OPFS, the IndexedDB copy and memory', () => {
		expect(storageStatus(facts())).toEqual({
			where: 'On this device',
			kept: 'Kept by the browser',
			drive: 'Synced 1 h ago'
		});
		expect(storageStatus(facts({ storage: 'idb', persisted: false })).where).toBe('IndexedDB copy');
		expect(storageStatus(facts({ storage: 'idb', persisted: false })).kept).toBe(
			'May be cleared by the browser'
		);
		expect(storageStatus(facts({ storage: 'memory' }))).toMatchObject({
			where: 'Memory only',
			kept: 'Lost when you close the app'
		});
		expect(storageStatus(facts({ persisted: null })).kept).toBe('');
	});
	it('shows Drive state', () => {
		expect(storageStatus(facts({ googleOn: false })).drive).toBe('Drive not connected');
		expect(storageStatus(facts({ lastSyncedAt: null })).drive).toBe('Not synced yet');
	});
	it('formats ages', () => {
		expect(ago(10_000)).toBe('just now');
		expect(ago(5 * 60_000)).toBe('5 min ago');
		expect(ago(25 * 60 * 60_000)).toBe('1 day ago');
		expect(ago(3 * 24 * 60 * 60_000)).toBe('3 days ago');
	});
});

describe('storageWarning', () => {
	it('warns when running from memory, before anything else', () => {
		expect(storageWarning(facts({ storage: 'memory', lastSyncedAt: null }))?.kind).toBe('memory');
	});
	it('warns when Drive has not synced for 3 days', () => {
		expect(storageWarning(facts({ lastSyncedAt: NOW - STALE_SYNC_MS + 60_000 }))).toBeNull();
		const w = storageWarning(facts({ lastSyncedAt: NOW - STALE_SYNC_MS }));
		expect(w?.kind).toBe('stale-sync');
		expect(w?.text).toContain('3 days ago');
	});
	it('warns when connected but never synced, and not when Google is off', () => {
		expect(storageWarning(facts({ lastSyncedAt: null }))?.kind).toBe('no-backup');
		expect(storageWarning(facts({ googleOn: false, lastSyncedAt: null }))).toBeNull();
	});
	it('is quiet when all is well', () => {
		expect(storageWarning(facts())).toBeNull();
	});
});

describe('shouldNudgeInstall', () => {
	const base = { ios: true, standalone: false, dismissedAt: null, now: NOW };
	it('nudges in iPhone Safari only', () => {
		expect(shouldNudgeInstall(base)).toBe(true);
		expect(shouldNudgeInstall({ ...base, standalone: true })).toBe(false);
		expect(shouldNudgeInstall({ ...base, ios: false })).toBe(false);
	});
	it('stays hidden for two weeks after Not now', () => {
		expect(shouldNudgeInstall({ ...base, dismissedAt: NOW - 1000 })).toBe(false);
		expect(shouldNudgeInstall({ ...base, dismissedAt: NOW - NUDGE_SNOOZE_MS })).toBe(true);
	});
});

describe('requestPersistence', () => {
	afterEach(() => vi.unstubAllGlobals());
	it('asks once when not yet persisted', async () => {
		const persist = vi.fn(async () => true);
		vi.stubGlobal('navigator', { storage: { persisted: async () => false, persist } });
		expect(await requestPersistence()).toBe(true);
		expect(persist).toHaveBeenCalledTimes(1);
	});
	it('does not ask again when already persisted', async () => {
		const persist = vi.fn(async () => true);
		vi.stubGlobal('navigator', { storage: { persisted: async () => true, persist } });
		expect(await requestPersistence()).toBe(true);
		expect(persist).not.toHaveBeenCalled();
	});
	it('returns null without the API', async () => {
		vi.stubGlobal('navigator', {});
		expect(await requestPersistence()).toBeNull();
	});
});
