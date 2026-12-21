/**
 * Local database. UI and other modules import from here only:
 *
 *   const { cards, settings } = await getRepos();
 *   await cards.create({ front: 'hola', back: 'hello' });
 */
import { openDbFromBytes, openMainDb } from './client';
import { withoutLocalMeta } from './share';
import { createRepos, type Repos } from './repos';

export * from './types';
export type { Db, SqlRunner } from './db';
export type { Repos } from './repos';
export { createRepos } from './repos';
export { openMainDb, openDbFromBytes } from './client';
export { migrate, SCHEMA_VERSION } from './migrations';

let reposPromise: Promise<Repos> | null = null;

/** Repositories for the app's database. Opens and migrates it on first use. */
export function getRepos(): Promise<Repos> {
	reposPromise ??= (async () => {
		const db = await openMainDb();
		const repos = createRepos(db);
		if (!(await repos.meta.get('device_id'))) {
			await repos.meta.set('device_id', crypto.randomUUID());
		}
		return repos;
	})();
	reposPromise.catch(() => (reposPromise = null));
	return reposPromise;
}

/** True when the database could not use persistent storage (show a warning). */
export async function isMemoryOnly(): Promise<boolean> {
	return (await openMainDb()).isMemoryOnly;
}

/** All user data as a SQLite file (backup, sync), without this device's own values and keys. */
export async function exportDatabase(): Promise<Uint8Array> {
	return withoutLocalMeta(await (await openMainDb()).exportBytes(), openDbFromBytes);
}

/** Resolves with this device's id. */
export async function getDeviceId(): Promise<string> {
	return (await (await getRepos()).meta.get('device_id'))!;
}
