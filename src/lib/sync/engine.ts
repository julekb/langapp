import { describe, log, logWarn } from '../debug/log';
import type { Db, SqlRunner } from '../db/db';
import type { DriveClient, DriveFileMeta } from '../google/drive';
import { isGoogleError } from '../google/errors';
import { contentDigest, mergeInto } from './merge';

export type SyncStatus =
	| { kind: 'idle' }
	| { kind: 'syncing' }
	| { kind: 'synced'; at: number }
	| { kind: 'offline' }
	| { kind: 'needs-reconnect' }
	| { kind: 'no-folder' }
	| { kind: 'error'; message: string };

export const MAX_TRIES = 3;

const META_VERSION = 'sync_drive_version';
const META_SYNCED_AT = 'sync_last_synced_at';
/** `contentDigest` of what Drive holds; a different local digest means there is something to upload. */
const META_DIGEST = 'sync_digest';

export interface SyncMeta {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
}

export interface SyncEngineOptions {
	db: SqlRunner;
	meta: SyncMeta;
	drive: Pick<DriveClient, 'find' | 'getMetadata' | 'download' | 'create' | 'update'>;
	/** Whole local database as a SQLite file. */
	exportBytes: () => Promise<Uint8Array>;
	/** Open a second database from file bytes; the engine closes it. */
	openFromBytes: (bytes: Uint8Array) => Promise<Db>;
	/** False when the user has not connected Google: sync is skipped quietly. */
	isConnected: () => boolean;
	now?: () => number;
}

export type SyncResult = 'synced' | 'skipped' | 'failed';

/** Merge-based sync of the local database with one file in Drive. */
export function createSyncEngine(options: SyncEngineOptions) {
	const { db, meta, drive, now = Date.now } = options;
	let status: SyncStatus = { kind: 'idle' };
	const listeners = new Set<(s: SyncStatus) => void>();
	let running: Promise<SyncResult> | null = null;

	function setStatus(next: SyncStatus) {
		if (next.kind !== status.kind || next.kind === 'error')
			log(
				next.kind === 'error' || next.kind === 'needs-reconnect' ? 'warn' : 'info',
				'sync',
				describe(next)
			);
		status = next;
		for (const l of listeners) l(next);
	}

	/** One attempt. Returns false when Drive changed under us and we should start over. */
	async function attempt(): Promise<boolean> {
		const startedAt = now();
		const remote: DriveFileMeta | null = await drive.find();
		const seen = await meta.get(META_VERSION);

		// Always taken before the export: an edit made in between is then uploaded and
		// still counts as local, which costs one extra upload but never loses the edit.
		let digest: string;
		if (!remote) {
			digest = await contentDigest(db);
			const created = await drive.create(await options.exportBytes());
			await finish(created.version, digest, startedAt);
			return true;
		}

		let dirty: boolean;
		if (remote.version !== seen) {
			// On a new device this takes every row as it is, with its original dates.
			const other = await options.openFromBytes(await drive.download(remote.id));
			try {
				await mergeInto(db, other);
				// Merge the other way into the throwaway copy: any change there means
				// the remote file is missing something we have.
				dirty = (await mergeInto(other, db)).changed > 0;
				// The copy, not `db`, which may have been edited since it was compared.
				digest = await contentDigest(other);
			} finally {
				await other.close();
			}
		} else {
			digest = await contentDigest(db);
			dirty = digest !== (await storedDigest());
		}

		if (!dirty) {
			await finish(remote.version, digest, startedAt);
			return true;
		}

		// Someone may have uploaded while we merged.
		const latest = await drive.getMetadata(remote.id);
		if (latest.version !== remote.version) return false;

		const uploaded = await drive.update(remote.id, await options.exportBytes());
		await finish(uploaded.version, digest, startedAt);
		return true;
	}

	const storedDigest = async () => (await meta.get(META_DIGEST)) ?? '';

	/** Remember what Drive holds now. */
	async function finish(version: string, digest: string, startedAt: number) {
		await meta.set(META_VERSION, version);
		await meta.set(META_DIGEST, digest);
		await meta.set(META_SYNCED_AT, String(startedAt));
	}

	async function run(): Promise<SyncResult> {
		if (!options.isConnected()) return 'skipped';
		setStatus({ kind: 'syncing' });
		try {
			for (let i = 0; i < MAX_TRIES; i++) {
				if (await attempt()) {
					setStatus({ kind: 'synced', at: Number(await meta.get(META_SYNCED_AT)) });
					return 'synced';
				}
			}
			setStatus({ kind: 'error', message: 'Drive kept changing during sync. Try again.' });
			return 'failed';
		} catch (e) {
			logWarn('sync', 'Sync failed:', e);
			if (isGoogleError(e, 'offline')) setStatus({ kind: 'offline' });
			else if (isGoogleError(e, 'no-folder')) setStatus({ kind: 'no-folder' });
			else if (isGoogleError(e, 'auth-needed')) setStatus({ kind: 'needs-reconnect' });
			else if (isGoogleError(e, 'rate-limited'))
				setStatus({ kind: 'error', message: 'Google Drive is busy. Try again later.' });
			else setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
			return 'failed';
		}
	}

	return {
		get status() {
			return status;
		},
		/** Svelte-store compatible: calls `fn` now and on each change. */
		subscribe(fn: (s: SyncStatus) => void) {
			fn(status);
			listeners.add(fn);
			return () => {
				listeners.delete(fn);
			};
		},
		/** Show the time of the last sync before the first sync of this session. */
		async loadLastSynced() {
			const at = Number(await meta.get(META_SYNCED_AT));
			if (at && status.kind === 'idle') setStatus({ kind: 'synced', at });
		},
		/** True while a sync runs. */
		get busy() {
			return running !== null;
		},
		/** When Drive last had all local changes (epoch ms), or 0. */
		async lastSyncedAt(): Promise<number> {
			return Number(await meta.get(META_SYNCED_AT)) || 0;
		},
		/** Local changes not yet uploaded to Drive (they wait here until the next sync). */
		async hasLocalChanges(): Promise<boolean> {
			return (await contentDigest(db)) !== (await storedDigest());
		},
		/** Sync now. Calls made while a sync runs share it. Never throws. */
		sync(): Promise<SyncResult> {
			running ??= run().finally(() => (running = null));
			return running;
		}
	};
}

export type SyncEngine = ReturnType<typeof createSyncEngine>;
