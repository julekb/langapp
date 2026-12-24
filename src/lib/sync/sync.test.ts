import { describe, expect, it } from 'vitest';
import type { Db } from '../db/db';
import { createRepos } from '../db/repos';
import { openOldTestDb, openTestDb, openTestDbFromBytes } from '../db/testing';
import { GoogleError } from '../google/errors';
import type { DriveFileMeta } from '../google/drive';
import { syncAfterChanges } from './after-change';
import { mergeInto } from './merge';
import { createSyncEngine, type SyncEngine } from './engine';

/** In-memory stand-in for the Drive file, with a version counter. */
function fakeDrive() {
	let bytes: Uint8Array | null = null;
	let version = 0;
	const calls = { downloads: 0, uploads: 0 };
	const state = { offline: false, onBeforeUpdate: undefined as undefined | (() => Promise<void>) };
	const meta = (): DriveFileMeta => ({
		id: 'f1',
		version: String(version),
		modifiedTime: new Date().toISOString()
	});
	const guard = () => {
		if (state.offline) throw new GoogleError('offline', 'offline');
	};
	return {
		state,
		calls,
		get version() {
			return version;
		},
		client: {
			async find() {
				guard();
				return bytes ? meta() : null;
			},
			async getMetadata() {
				guard();
				return meta();
			},
			async download() {
				guard();
				calls.downloads++;
				return bytes!.slice();
			},
			async create(b: Uint8Array) {
				guard();
				bytes = b.slice();
				version++;
				return meta();
			},
			async update(_id: string, b: Uint8Array) {
				guard();
				calls.uploads++;
				await state.onBeforeUpdate?.();
				bytes = b.slice();
				version++;
				return meta();
			}
		}
	};
}

interface Device {
	db: Db;
	repos: ReturnType<typeof createRepos>;
	engine: SyncEngine;
	setNow(t: number): void;
}

async function device(drive: ReturnType<typeof fakeDrive>, id: string): Promise<Device> {
	const db = await openTestDb();
	let t = 1000;
	const repos = createRepos(db, { now: () => t, deviceId: async () => id });
	await repos.meta.set('device_id', id);
	const engine = createSyncEngine({
		db,
		meta: repos.meta,
		drive: drive.client,
		exportBytes: () => db.exportBytes(),
		openFromBytes: openTestDbFromBytes,
		isConnected: () => true,
		now: () => t
	});
	return { db, repos, engine, setNow: (n) => (t = n) };
}

const stateFor = (card_id: string, reps: number) => ({
	card_id,
	side: 'front' as const,
	due: 9000,
	stability: 1,
	difficulty: 5,
	elapsed_days: 0,
	scheduled_days: 1,
	learning_steps: 0,
	reps,
	lapses: 0,
	state: 2,
	last_review: 2000
});

const log = (id: string, card_id: string, reviewed_at: number) => ({
	id,
	card_id,
	rating: 3,
	state: 2,
	due: 9000,
	stability: 1,
	difficulty: 5,
	elapsed_days: 0,
	last_elapsed_days: 0,
	scheduled_days: 1,
	learning_steps: 0,
	reviewed_at,
	duration_ms: 100
});

async function snapshot(d: Device) {
	return {
		cards: await d.db.all('SELECT * FROM cards ORDER BY id'),
		state: await d.db.all('SELECT * FROM card_state ORDER BY card_id, side'),
		logs: await d.db.all('SELECT * FROM review_logs ORDER BY id'),
		settings: await d.db.all('SELECT * FROM settings ORDER BY key'),
		notes: await d.db.all('SELECT * FROM notes ORDER BY id'),
		topics: await d.db.all('SELECT * FROM topics ORDER BY id'),
		attempts: await d.db.all('SELECT * FROM writing_attempts ORDER BY id'),
		conversations: await d.db.all('SELECT * FROM conversations ORDER BY id'),
		conversationMessages: await d.db.all('SELECT * FROM conversation_messages ORDER BY id')
	};
}

/** Shared starting point: card c1 on both devices. */
async function twoDevices() {
	const drive = fakeDrive();
	const a = await device(drive, 'A');
	const b = await device(drive, 'B');
	await a.repos.cards.create({ front: 'hola', back: 'hello' }, 'c1');
	await a.repos.cardState.save(stateFor('c1', 0));
	a.setNow(2000);
	b.setNow(2000);
	await a.engine.sync();
	await b.engine.sync();
	return { drive, a, b };
}

describe('sync engine', () => {
	it('uploads on first sync and a new device takes the remote file', async () => {
		const drive = fakeDrive();
		const a = await device(drive, 'A');
		await a.repos.cards.create({ front: 'hola', back: 'hello' }, 'c1');
		expect(await a.engine.sync()).toBe('synced');
		expect(drive.version).toBe(1);

		const b = await device(drive, 'B');
		await b.engine.sync();
		expect((await b.repos.cards.get('c1'))?.front).toBe('hola');
		// B keeps its own device id.
		expect(await b.repos.meta.get('device_id')).toBe('B');
		expect(b.engine.status.kind).toBe('synced');
	});

	it('does not upload when nothing changed', async () => {
		const { drive, a } = await twoDevices();
		const v = drive.version;
		a.setNow(5000);
		await a.engine.sync();
		expect(drive.version).toBe(v);
	});

	it.each([
		['A then B', ['a', 'b', 'a'] as const],
		['B then A', ['b', 'a', 'b'] as const]
	])('merges offline edits and reviews in order %s', async (_name, order) => {
		const { a, b } = await twoDevices();
		a.setNow(3000);
		b.setNow(4000);
		// Offline edits on both sides.
		await a.repos.cards.create({ front: 'adiós', back: 'bye' }, 'ca');
		await b.repos.cards.create({ front: 'gato', back: 'cat' }, 'cb');
		await a.repos.cards.update('c1', { back: 'hello (A)' });
		await b.repos.cards.update('c1', { back: 'hello (B)' }); // later: wins
		await a.repos.cardState.save(stateFor('c1', 1));
		await a.repos.reviewLogs.append(log('la', 'c1', 3100));
		await b.repos.cardState.save(stateFor('c1', 2));
		await b.repos.reviewLogs.append(log('lb', 'c1', 4100));
		await a.repos.settings.set('newPerDay', 30);

		for (const who of order) await (who === 'a' ? a : b).engine.sync();

		const sa = await snapshot(a);
		const sb = await snapshot(b);
		expect(sa).toEqual(sb);
		expect(sa.logs.map((l) => (l as { id: string }).id)).toEqual(['la', 'lb']);
		expect(sa.cards).toHaveLength(3);
		expect((sa.cards.find((c) => (c as { id: string }).id === 'c1') as { back: string }).back).toBe(
			'hello (B)'
		);
		expect((sa.state[0] as { reps: number }).reps).toBe(2);
		expect(sa.settings).toHaveLength(1);
	});

	it('merges deletes', async () => {
		const { a, b } = await twoDevices();
		a.setNow(3000);
		await a.repos.cards.softDelete('c1');
		await a.engine.sync();
		await b.engine.sync();
		expect(await b.repos.cards.get('c1')).toBeNull();
		expect((await snapshot(a)).cards).toEqual((await snapshot(b)).cards);
	});

	it('converges when both edit the same row at the same time', async () => {
		const { a, b } = await twoDevices();
		a.setNow(3000);
		b.setNow(3000);
		await a.repos.cards.update('c1', { back: 'one' });
		await b.repos.cards.update('c1', { back: 'two' });
		await a.engine.sync();
		await b.engine.sync();
		await a.engine.sync();
		expect(await snapshot(a)).toEqual(await snapshot(b));
	});

	it('starts over when Drive changes between download and upload', async () => {
		const { drive, a, b } = await twoDevices();
		a.setNow(3000);
		b.setNow(4000);
		await a.repos.cards.create({ front: 'uno', back: 'one' }, 'ca');
		await b.repos.cards.create({ front: 'dos', back: 'two' }, 'cb');
		// B uploads in the middle of A's first attempt.
		let injected = false;
		drive.state.onBeforeUpdate = async () => {
			if (injected) return;
			injected = true;
			drive.state.onBeforeUpdate = undefined;
			await b.engine.sync();
		};
		// The injected upload happens inside update(), after A's version check, so force
		// the conflict through getMetadata instead: bump the version before the check.
		drive.state.onBeforeUpdate = undefined;
		const realGet = drive.client.getMetadata;
		let bumped = false;
		drive.client.getMetadata = async () => {
			if (!bumped) {
				bumped = true;
				await b.engine.sync();
			}
			return realGet();
		};
		expect(await a.engine.sync()).toBe('synced');
		await b.engine.sync();
		const sa = await snapshot(a);
		expect(sa.cards).toHaveLength(3);
		expect(sa).toEqual(await snapshot(b));
	});

	it('gives up after 3 tries', async () => {
		const { drive, a, b } = await twoDevices();
		a.setNow(3000);
		await a.repos.cards.create({ front: 'uno', back: 'one' }, 'ca');
		const realGet = drive.client.getMetadata;
		let n = 0;
		drive.client.getMetadata = async () => {
			const m = await realGet();
			// Every check sees a newer version than the one we merged.
			return { ...m, version: `${m.version}-${n++}` };
		};
		expect(await a.engine.sync()).toBe('failed');
		expect(n).toBe(3);
		expect(a.engine.status.kind).toBe('error');
		void b;
	});

	it('reports offline and needs-reconnect without throwing', async () => {
		const { drive, a } = await twoDevices();
		drive.state.offline = true;
		expect(await a.engine.sync()).toBe('failed');
		expect(a.engine.status.kind).toBe('offline');

		drive.state.offline = false;
		drive.client.find = async () => {
			throw new GoogleError('auth-needed', 'no');
		};
		await a.engine.sync();
		expect(a.engine.status.kind).toBe('needs-reconnect');
	});

	it('keeps changes made while sync is paused and uploads them after Reconnect', async () => {
		const { drive, a, b } = await twoDevices();
		expect(await a.engine.hasLocalChanges()).toBe(false);
		expect(await a.engine.lastSyncedAt()).toBe(2000);

		// Token expired: every sync fails until Reconnect, but changes are saved locally.
		const find = drive.client.find;
		drive.client.find = async () => {
			throw new GoogleError('auth-needed', 'expired');
		};
		a.setNow(3000);
		await a.repos.cards.create({ front: 'adiós', back: 'bye' }, 'c2');
		a.setNow(3500);
		await a.repos.cards.create({ front: 'gato', back: 'cat' }, 'c3');
		expect(await a.engine.sync()).toBe('failed');
		expect(a.engine.status.kind).toBe('needs-reconnect');
		expect(await a.engine.hasLocalChanges()).toBe(true);
		expect(await a.engine.lastSyncedAt()).toBe(2000);

		// Reconnect: the next sync uploads both queued changes.
		drive.client.find = find;
		a.setNow(4000);
		expect(await a.engine.sync()).toBe('synced');
		expect(await a.engine.hasLocalChanges()).toBe(false);
		expect(await a.engine.lastSyncedAt()).toBe(4000);
		b.setNow(4100);
		await b.engine.sync();
		const fronts = (await b.db.all<{ front: string }>('SELECT front FROM cards ORDER BY id')).map(
			(r) => r.front
		);
		expect(fronts).toEqual(['hola', 'adiós', 'gato']);
	});

	it('skips quietly when not connected', async () => {
		const drive = fakeDrive();
		const db = await openTestDb();
		const repos = createRepos(db);
		const engine = createSyncEngine({
			db,
			meta: repos.meta,
			drive: drive.client,
			exportBytes: () => db.exportBytes(),
			openFromBytes: openTestDbFromBytes,
			isConnected: () => false
		});
		expect(await engine.sync()).toBe('skipped');
		expect(engine.status.kind).toBe('idle');
		expect(drive.version).toBe(0);
	});

	it('shares one run between overlapping calls', async () => {
		const drive = fakeDrive();
		const a = await device(drive, 'A');
		await a.repos.cards.create({ front: 'hola', back: 'hello' }, 'c1');
		await Promise.all([a.engine.sync(), a.engine.sync()]);
		expect(drive.version).toBe(1);
	});

	it('syncs notes, topics and writing attempts and their deletes', async () => {
		const { a, b } = await twoDevices();
		a.setNow(3000);
		await a.repos.notes.create({ title: 'Class', text: 'text' }, 'n1');
		await a.repos.topics.createMany([{ name: 'Subjuntivo', examples: ['x'], note_id: 'n1' }]);
		await a.repos.writingAttempts.create(
			{ kind: 'free', prompt: 'p', answer: 'a', feedback: { ok: true } },
			'w1'
		);
		await a.engine.sync();
		await b.engine.sync();
		expect((await b.repos.notes.get('n1'))?.title).toBe('Class');
		expect((await b.repos.topics.listByNote('n1'))[0].examples).toEqual(['x']);
		expect((await b.repos.writingAttempts.get('w1'))?.feedback).toEqual({ ok: true });

		b.setNow(4000);
		await b.repos.notes.softDelete('n1');
		await b.engine.sync();
		await a.engine.sync();
		expect(await a.repos.notes.get('n1')).toBeNull();
		expect(await snapshot(a)).toEqual(await snapshot(b));
	});

	it('syncs conversations, messages and soft deletes', async () => {
		const { a, b } = await twoDevices();
		a.setNow(3000);
		await a.repos.conversations.create({ topic_kind: 'vocab' }, 'c1');
		await a.repos.conversations.appendMessage('c1', { role: 'user', content: 'hola' }, 'm1');
		await a.repos.conversations.finish('c1', { next_steps: ['a'] });
		await a.engine.sync();
		await b.engine.sync();
		const got = await b.repos.conversations.get('c1');
		expect(got?.messages.map((m) => m.content)).toEqual(['hola']);
		expect(got?.summary).toEqual({ next_steps: ['a'] });

		b.setNow(4000);
		await b.repos.conversations.softDelete('c1');
		await b.engine.sync();
		await a.engine.sync();
		expect(await a.repos.conversations.get('c1')).toBeNull();
		expect(await snapshot(a)).toEqual(await snapshot(b));
	});

	describe('settles after receiving changes', () => {
		const MIN = 60_000;
		const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

		/** Sync after changes like the app does, with a short delay; counts the syncs started. */
		function watch(d: Device) {
			const seen = { syncs: 0 };
			const stop = syncAfterChanges({
				onWrite: (fn) => d.db.addWriteListener(fn),
				engine: {
					get busy() {
						return d.engine.busy;
					},
					hasLocalChanges: () => d.engine.hasLocalChanges(),
					sync: () => {
						seen.syncs++;
						return d.engine.sync();
					}
				},
				canSync: () => true,
				delayMs: 10
			});
			return { seen, stop };
		}

		/** `d` receives what is in Drive; then nobody edits and nothing more may happen. */
		async function expectSettles(drive: ReturnType<typeof fakeDrive>, d: Device) {
			const w = watch(d);
			const { uploads, downloads } = drive.calls;
			await d.engine.sync();
			await wait(150);
			w.stop();
			expect(w.seen.syncs).toBe(0);
			expect(drive.calls).toEqual({ downloads: downloads + 1, uploads });
			expect(await d.engine.hasLocalChanges()).toBe(false);
			// A later sync (app start, Sync now) finds nothing to do either.
			await d.engine.sync();
			expect(drive.calls).toEqual({ downloads: downloads + 1, uploads });
		}

		it('on a new device', async () => {
			const drive = fakeDrive();
			const a = await device(drive, 'A');
			await a.repos.cards.create({ front: 'hola', back: 'hello' }, 'c1');
			await a.repos.reviewLogs.append(log('la', 'c1', 1000));
			await a.engine.sync();
			const b = await device(drive, 'B');
			await expectSettles(drive, b);
			expect(await snapshot(b)).toEqual(await snapshot(a));
		});

		it.each([
			['same clock', 0],
			['sender 5 minutes ahead', 5 * MIN],
			['sender 5 minutes behind', -5 * MIN]
		])('on an existing device, %s', async (_name, skew) => {
			const drive = fakeDrive();
			const [a, b] = [await device(drive, 'A'), await device(drive, 'B')];
			const t = 100 * MIN;
			a.setNow(t + skew);
			b.setNow(t);
			await a.repos.cards.create({ front: 'hola', back: 'hello' }, 'c1');
			await a.engine.sync();
			await b.engine.sync();
			a.setNow(t + skew + 2000);
			b.setNow(t + 1000);
			await a.repos.cards.create({ front: 'gato', back: 'cat' }, 'c2');
			await a.repos.reviewLogs.append(log('la', 'c1', t + skew + 2000));
			await a.engine.sync();
			await expectSettles(drive, b);
			expect(await snapshot(b)).toEqual(await snapshot(a));
		});

		it.each(['new', 'existing'])(
			'and uploads an edit made during a sync, %s device',
			async (kind) => {
				const drive = fakeDrive();
				const [a, b] = [await device(drive, 'A'), await device(drive, 'B')];
				a.setNow(5 * MIN);
				await a.repos.cards.create({ front: 'hola', back: 'hello' }, 'c1');
				await a.engine.sync();
				if (kind === 'existing') {
					await b.engine.sync();
					await a.repos.cards.create({ front: 'gato', back: 'cat' }, 'c2');
					await a.engine.sync();
				}
				// B's edit lands at each step of the sync in turn.
				const w = watch(b);
				const syncing = b.engine.sync();
				for (let i = 0; i < 40; i++) {
					await b.repos.cards.create({ front: `during ${i}`, back: 'x' }, `d${i}`);
				}
				await syncing;
				await wait(150);
				w.stop();
				expect(await b.engine.hasLocalChanges()).toBe(false);
				const { uploads } = drive.calls;
				await a.engine.sync();
				expect(drive.calls.uploads).toBe(uploads);
				expect(await snapshot(a)).toEqual(await snapshot(b));
				expect(await a.repos.cards.count()).toBe(kind === 'existing' ? 42 : 41);
			}
		);

		it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])(
			'and never forgets a single edit made just before local read %i',
			async (n) => {
				const { a, b } = await twoDevices();
				a.setNow(3000);
				await a.repos.cards.create({ front: 'gato', back: 'cat' }, 'c2');
				await a.engine.sync();
				// `mergeInto(other, db)` reads the tables one by one: edit between those reads.
				const all = b.db.all.bind(b.db);
				let reads = 0;
				b.db.all = (async (sql: string, params?: []) => {
					if (!sql.includes('local_meta') && ++reads === n)
						await b.repos.cards.update('c1', { back: 'edited' });
					return all(sql, params);
				}) as typeof b.db.all;
				await b.engine.sync();
				b.db.all = all as typeof b.db.all;
				if (await b.engine.hasLocalChanges()) await b.engine.sync();
				await a.engine.sync();
				expect((await b.repos.cards.get('c1'))?.back).toBe((await a.repos.cards.get('c1'))?.back);
				if (reads >= n) expect((await a.repos.cards.get('c1'))?.back).toBe('edited');
			}
		);

		it('uploads an edit made while the upload runs', async () => {
			const { drive, a, b } = await twoDevices();
			a.setNow(3000);
			await a.repos.cards.create({ front: 'uno', back: 'one' }, 'c2');
			drive.state.onBeforeUpdate = async () => {
				drive.state.onBeforeUpdate = undefined;
				// Even a clock that was set back does not hide the edit.
				a.setNow(500);
				await a.repos.cards.create({ front: 'dos', back: 'two' }, 'c3');
			};
			await a.engine.sync();
			expect(await a.engine.hasLocalChanges()).toBe(true);
			await a.engine.sync();
			await b.engine.sync();
			expect(await b.repos.cards.count()).toBe(3);
		});

		it('uploads once after an update from a version that kept no digest', async () => {
			const { drive, a } = await twoDevices();
			await a.repos.meta.delete('sync_digest');
			const { uploads } = drive.calls;
			await a.engine.sync();
			await a.engine.sync();
			expect(drive.calls.uploads).toBe(uploads + 1);
			expect(await a.engine.hasLocalChanges()).toBe(false);
		});

		it('a merge that changes nothing does not notify write listeners', async () => {
			const { a, b } = await twoDevices();
			let writes = 0;
			b.db.addWriteListener(() => writes++);
			expect((await mergeInto(b.db, a.db)).changed).toBe(0);
			expect(writes).toBe(0);
			await a.repos.cards.create({ front: 'gato', back: 'cat' }, 'c2');
			expect((await mergeInto(b.db, a.db)).changed).toBe(1);
			expect(writes).toBe(1);
		});
	});

	describe('upgrading from version 4', () => {
		/** Two devices and Drive as version 4 left them: same rows, plus a review only B has. */
		async function v4File(onlyOnB = false): Promise<Uint8Array> {
			const old = await openOldTestDb(4);
			await old.exec(`
				INSERT INTO notes VALUES ('n1', 'Class', 'paste', 'text', 1797807600000, 1500, 1500, NULL);
				INSERT INTO cards (id, front, back, source, tags, created_at, updated_at) VALUES
					('c1', 'hola', 'hello', 'Class', '["notes"]', 1500, 1500),
					('c2', 'gato', 'cat', '', '[]', 1500, 1500);
				INSERT INTO card_state VALUES
					('c1', 9000, 1, 5, 0, 1, 0, 3, 0, 2, 2000, 2000),
					('c2', 9000, 1, 5, 0, 1, 0, 1, 0, 2, 2000, 2000);
				INSERT INTO card_state_back VALUES ('c1', 9500, 2, 5, 0, 1, 0, 6, 0, 2, 2100, 2100);`);
			if (onlyOnB)
				await old.exec(`
					UPDATE card_state_back SET reps = 7, updated_at = 2500 WHERE card_id = 'c1';
					INSERT INTO card_state_back VALUES ('c2', 9500, 2, 5, 0, 1, 0, 1, 0, 2, 2500, 2500);`);
			return old.exportBytes();
		}

		async function upgraded(drive: ReturnType<typeof fakeDrive>, id: string, bytes: Uint8Array) {
			const d = await device(drive, id);
			// What the device had before the update, upgraded in place.
			await mergeInto(d.db, await openTestDbFromBytes(bytes));
			d.setNow(3000);
			return d;
		}

		it.each([
			['A first', ['a', 'b', 'a'] as const],
			['B first', ['b', 'a', 'b'] as const]
		])('both devices keep all progress and note links, %s', async (_name, order) => {
			const drive = fakeDrive();
			await drive.client.create(await v4File());
			const a = await upgraded(drive, 'A', await v4File());
			const b = await upgraded(drive, 'B', await v4File(true));
			for (const who of order) expect(await (who === 'a' ? a : b).engine.sync()).toBe('synced');

			expect(await snapshot(a)).toEqual(await snapshot(b));
			const reps = (await a.repos.cardState.listAll()).map((s) => [s.card_id, s.side, s.reps]);
			expect(reps.sort()).toEqual([
				['c1', 'back', 7],
				['c1', 'front', 3],
				['c2', 'back', 1],
				['c2', 'front', 1]
			]);
			expect((await a.repos.cards.listByNote('n1')).map((c) => c.id)).toEqual(['c1']);
			expect(await a.repos.notes.get('n1')).not.toHaveProperty('class_date');

			// Nothing left to do on either side.
			const { uploads } = drive.calls;
			await a.engine.sync();
			await b.engine.sync();
			expect(drive.calls.uploads).toBe(uploads);
		});

		it('a device that has not changed anything uploads the new layout once', async () => {
			const drive = fakeDrive();
			await drive.client.create(await v4File());
			const a = await upgraded(drive, 'A', await v4File());
			// It had already synced this Drive version, with the digest of the old layout.
			await a.repos.meta.set('sync_drive_version', String(drive.version));
			await a.repos.meta.set('sync_digest', 'old layout');
			await a.engine.sync();
			await a.engine.sync();
			expect(drive.calls).toEqual({ downloads: 0, uploads: 1 });
		});
	});

	it('merges reviews of the two sides of one card made on different devices', async () => {
		const { a, b } = await twoDevices();
		a.setNow(3000);
		b.setNow(4000);
		await a.repos.cardState.save(stateFor('c1', 5));
		await b.repos.cardState.save({ ...stateFor('c1', 8), side: 'back' });
		for (const d of [a, b, a]) await d.engine.sync();
		expect(await snapshot(a)).toEqual(await snapshot(b));
		expect((await a.repos.cardState.get('c1', 'front'))?.reps).toBe(5);
		expect((await a.repos.cardState.get('c1', 'back'))?.reps).toBe(8);
	});

	describe('older schema in Drive', () => {
		it('merges conversations with a remote that predates them', async () => {
			const drive = fakeDrive();
			const old = await openOldTestDb(2);
			await old.exec(
				"INSERT INTO cards (id, front, back, created_at, updated_at) VALUES ('c1', 'hola', 'hi', 1500, 1500)"
			);
			await drive.client.create(await old.exportBytes());
			const a = await device(drive, 'A');
			await a.repos.conversations.create({ topic_kind: 'custom', topic_ref: 'x' }, 'cv1');
			await a.repos.conversations.appendMessage('cv1', { role: 'user', content: 'hi' }, 'm1');
			a.setNow(2000);
			expect(await a.engine.sync()).toBe('synced');
			const b = await device(drive, 'B');
			b.setNow(3000);
			await b.engine.sync();
			expect((await b.repos.conversations.get('cv1'))?.messages).toHaveLength(1);
			expect(await b.repos.cards.get('c1')).not.toBeNull();
		});

		/** A file as written by schema version 1 (no notes tables), holding card c1. */
		async function v1File(): Promise<Uint8Array> {
			const old = await openOldTestDb(1);
			await old.exec(
				"INSERT INTO cards (id, front, back, created_at, updated_at) VALUES ('c1', 'hola', 'hello', 1500, 1500)"
			);
			return old.exportBytes();
		}

		it('newer local merges with an older remote and uploads the new schema', async () => {
			const drive = fakeDrive();
			await drive.client.create(await v1File());
			const a = await device(drive, 'A');
			await a.repos.notes.create({ title: 'Class', text: 't' }, 'n1');
			a.setNow(2000);
			expect(await a.engine.sync()).toBe('synced');
			expect(await a.repos.cards.get('c1')).not.toBeNull();
			expect(a.engine.status.kind).toBe('synced');
			// The uploaded file now carries the notes.
			const b = await device(drive, 'B');
			b.setNow(3000);
			await b.engine.sync();
			expect((await b.repos.notes.get('n1'))?.title).toBe('Class');
			expect(await b.repos.cards.get('c1')).not.toBeNull();
		});

		it('a new device restores an older remote file', async () => {
			const drive = fakeDrive();
			await drive.client.create(await v1File());
			const a = await device(drive, 'A');
			await a.engine.sync();
			expect(await a.repos.cards.get('c1')).not.toBeNull();
			expect(await a.repos.notes.list()).toEqual([]);
			await a.repos.notes.create({ title: 'later', text: 't' });
		});

		it('mergeInto works in both directions between a migrated and a new database', async () => {
			const old = await openTestDbFromBytes(await v1File());
			const fresh = await openTestDb();
			const fr = createRepos(fresh, { now: () => 2000 });
			await fr.notes.create({ title: 'n', text: 't' }, 'n1');
			await mergeInto(old, fresh);
			expect(await createRepos(old).notes.get('n1')).not.toBeNull();
			await mergeInto(fresh, old);
			expect(await fr.cards.get('c1')).not.toBeNull();
		});
	});
});
