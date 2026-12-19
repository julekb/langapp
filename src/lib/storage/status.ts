/** Storage status and warnings. Pure functions, no browser or database code. */
import type { StorageMode } from '../db/types';

/** Warn on Today when Drive has not synced for this long. */
export const STALE_SYNC_MS = 3 * 24 * 60 * 60 * 1000;
/** Hide the Home Screen nudge for this long after "Not now". */
export const NUDGE_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

export interface StorageFacts {
	storage: StorageMode;
	/** navigator.storage.persisted(); null when the browser can't tell. */
	persisted: boolean | null;
	/** Last successful Drive sync (epoch ms), 0 or null if never. */
	lastSyncedAt: number | null;
	/** Google is set up on this device (connected or waiting for Reconnect). */
	googleOn: boolean;
	now: number;
}

const WHERE: Record<StorageMode, string> = {
	opfs: 'On this device',
	idb: 'IndexedDB copy',
	memory: 'Memory only'
};

/** "2 days ago" style, rounded down; "just now" under a minute. */
export function ago(ms: number): string {
	const min = Math.floor(ms / 60_000);
	if (min < 1) return 'just now';
	if (min < 60) return `${min} min ago`;
	const h = Math.floor(min / 60);
	if (h < 24) return `${h} h ago`;
	const d = Math.floor(h / 24);
	return d === 1 ? '1 day ago' : `${d} days ago`;
}

export interface StorageStatus {
	/** Where data lives: "On this device", "IndexedDB copy" or "Memory only". */
	where: string;
	/** "Kept", "May be cleared by Safari" or "" when unknown. */
	kept: string;
	/** "Synced 2 h ago", "Not synced yet" or "Drive not connected". */
	drive: string;
}

export function storageStatus(f: StorageFacts): StorageStatus {
	return {
		where: WHERE[f.storage],
		kept:
			f.storage === 'memory'
				? 'Lost when you close the app'
				: f.persisted === true
					? 'Kept by the browser'
					: f.persisted === false
						? 'May be cleared by the browser'
						: '',
		drive: !f.googleOn
			? 'Drive not connected'
			: f.lastSyncedAt
				? `Synced ${ago(f.now - f.lastSyncedAt)}`
				: 'Not synced yet'
	};
}

export type StorageWarning =
	| { kind: 'memory'; text: string }
	| { kind: 'stale-sync'; text: string }
	| { kind: 'no-backup'; text: string };

/** The one warning Today shows, or null. Memory comes first. */
export function storageWarning(f: StorageFacts): StorageWarning | null {
	if (f.storage === 'memory')
		return {
			kind: 'memory',
			text: 'This browser is not keeping your data. Changes will be lost when you close the app.'
		};
	if (!f.googleOn) return null;
	if (!f.lastSyncedAt)
		return { kind: 'no-backup', text: 'Not backed up to Drive yet. Open Settings to sync.' };
	const age = f.now - f.lastSyncedAt;
	if (age >= STALE_SYNC_MS)
		return {
			kind: 'stale-sync',
			text: `Last Drive backup ${ago(age)}. Reconnect Google or tap Sync now in Settings.`
		};
	return null;
}

export interface NudgeFacts {
	ios: boolean;
	/** Running from the Home Screen. */
	standalone: boolean;
	/** When "Not now" was last tapped (epoch ms), or null. */
	dismissedAt: number | null;
	now: number;
}

/**
 * Nudge to Add to Home Screen on iPhone: Safari can clear the data of a site that is not
 * installed and not opened for 7 days.
 */
export function shouldNudgeInstall(f: NudgeFacts): boolean {
	if (!f.ios || f.standalone) return false;
	return !f.dismissedAt || f.now - f.dismissedAt >= NUDGE_SNOOZE_MS;
}
