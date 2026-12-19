import { describe, expect, it } from 'vitest';
import type { Db } from '../db/db';
import { createRepos } from '../db/repos';
import { openTestDb, openTestDbFromBytes } from '../db/testing';
import { GoogleError } from '../google/errors';
import type { DriveFileMeta } from '../google/drive';
import { mergeInto } from './merge';
import { createSyncEngine, type SyncEngine } from './engine';

/** In-memory stand-in for the Drive file, with a version counter. */
function fakeDrive() {
	let bytes: Uint8Array | null = null;
	let version = 0;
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
		state: await d.db.all('SELECT * FROM card_state ORDER BY card_id'),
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

	describe('older schema in Drive', () => {
		it('merges conversations with a remote that predates them', async () => {
			const drive = fakeDrive();
			const old = await openTestDb();
			await createRepos(old, { now: () => 1500 }).cards.create({ front: 'hola', back: 'hi' }, 'c1');
			await old.exec('DROP TABLE conversations; DROP TABLE conversation_messages;');
			await createRepos(old).meta.set('schema_version', '2');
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
			const old = await openTestDb();
			const r = createRepos(old, { now: () => 1500 });
			await r.cards.create({ front: 'hola', back: 'hello' }, 'c1');
			await old.exec(
				'DROP TABLE notes; DROP TABLE topics; DROP TABLE writing_attempts; DROP TABLE conversations; DROP TABLE conversation_messages;'
			);
			await r.meta.set('schema_version', '1');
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
