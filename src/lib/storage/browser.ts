/** Browser storage helpers: persistent storage and Home Screen detection. */
import { log } from '../debug/log';

type StorageManagerLike = {
	persist?: () => Promise<boolean>;
	persisted?: () => Promise<boolean>;
};

function manager(): StorageManagerLike | null {
	if (typeof navigator === 'undefined') return null;
	return (navigator as Navigator & { storage?: StorageManagerLike }).storage ?? null;
}

/** Whether the browser promised to keep the data; null when it can't tell. */
export async function isPersisted(): Promise<boolean | null> {
	const m = manager();
	if (!m?.persisted) return null;
	try {
		return await m.persisted();
	} catch {
		return null;
	}
}

/**
 * Ask the browser to keep the app's data (not clear it under storage pressure or after 7 days
 * unused on iOS). Safe to call on every start; returns the resulting state.
 */
export async function requestPersistence(): Promise<boolean | null> {
	const m = manager();
	if (!m?.persist) return null;
	try {
		if (await isPersisted()) return true;
		const granted = await m.persist();
		log(
			granted ? 'info' : 'warn',
			'storage',
			`persistent storage ${granted ? 'granted' : 'denied'}`
		);
		return granted;
	} catch (e) {
		log('warn', 'storage', `persist() failed: ${String(e)}`);
		return null;
	}
}

/** True when running from the Home Screen (or as an installed app). */
export function isStandalone(): boolean {
	if (typeof window === 'undefined') return false;
	if ((navigator as Navigator & { standalone?: boolean }).standalone) return true;
	return window.matchMedia?.('(display-mode: standalone)').matches ?? false;
}

const NUDGE_KEY = 'langapp.homeScreenNudge.dismissedAt';

export const installNudge = {
	dismissedAt(): number | null {
		const v = Number(globalThis.localStorage?.getItem(NUDGE_KEY));
		return v > 0 ? v : null;
	},
	dismiss(now = Date.now()) {
		globalThis.localStorage?.setItem(NUDGE_KEY, String(now));
	}
};
