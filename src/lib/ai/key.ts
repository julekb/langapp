/** The API key lives in `local_meta` (this device only, never synced). */
import type { Repos } from '../db/repos';

export const API_KEY_META_KEY = 'ai_api_key';

type MetaRepos = Pick<Repos, 'meta'>;

/**
 * Keys use only letters, digits, '-' and '_'. Pasting can add spaces, line breaks or invisible
 * characters (anywhere), which break the Authorization header, so drop everything else.
 */
export const cleanApiKey = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, '');

/** The saved key, or null when none is set. */
export async function getApiKey(repos: MetaRepos): Promise<string | null> {
	const v = await repos.meta.get(API_KEY_META_KEY);
	const key = v ? cleanApiKey(v) : '';
	return key || null;
}

export async function setApiKey(repos: MetaRepos, key: string): Promise<void> {
	await repos.meta.set(API_KEY_META_KEY, cleanApiKey(key));
}

/** Clears the key by deleting its row; `getApiKey` then returns null. */
export async function removeApiKey(repos: MetaRepos): Promise<void> {
	await repos.meta.delete(API_KEY_META_KEY);
}
