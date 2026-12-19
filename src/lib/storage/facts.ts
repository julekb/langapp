/** Gathers the facts for the storage status from the app's database, sync and Google. */
import { openMainDb } from '../db/index';
import { googleAuth, googleWasConnected } from '../google/index';
import { getSyncEngine } from '../sync/index';
import { isPersisted } from './browser';
import type { StorageFacts } from './status';

export async function loadStorageFacts(now = Date.now()): Promise<StorageFacts> {
	const [db, engine, persisted] = await Promise.all([openMainDb(), getSyncEngine(), isPersisted()]);
	return {
		storage: db.storage,
		persisted,
		lastSyncedAt: (await engine.lastSyncedAt()) || null,
		googleOn: googleAuth.status !== 'disconnected' || googleWasConnected(),
		now
	};
}
