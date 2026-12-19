/** The API key lives in `local_meta` (this device only, never synced). */
import type { Repos } from '../db/repos';

export const API_KEY_META_KEY = 'ai_api_key';

type MetaRepos = Pick<Repos, 'meta'>;

/** The saved key, or null when none is set. */
export async function getApiKey(repos: MetaRepos): Promise<string | null> {
	const v = await repos.meta.get(API_KEY_META_KEY);
	return v ? v : null;
}

export async function setApiKey(repos: MetaRepos, key: string): Promise<void> {
	await repos.meta.set(API_KEY_META_KEY, key.trim());
}

/** Clears the key (stored as an empty string; `getApiKey` then returns null). */
export async function removeApiKey(repos: MetaRepos): Promise<void> {
	await repos.meta.set(API_KEY_META_KEY, '');
}
