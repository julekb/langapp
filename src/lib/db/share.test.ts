import { expect, it } from 'vitest';
import { createRepos } from './repos';
import { withoutLocalMeta } from './share';
import { openTestDb, openTestDbFromBytes } from './testing';

const has = (bytes: Uint8Array, text: string) => Buffer.from(bytes).includes(text);

it('leaves the AI key and other device values out of the file, and keeps the data', async () => {
	const db = await openTestDb();
	const repos = createRepos(db);
	await repos.meta.set('ai_api_key', 'sk-ant-secret-123');
	await repos.cards.create({ front: 'hola', back: 'hello' });
	const raw = await db.exportBytes();
	expect(has(raw, 'sk-ant-secret-123')).toBe(true);

	const shared = await withoutLocalMeta(raw, openTestDbFromBytes);
	expect(has(shared, 'sk-ant-secret-123')).toBe(false);
	const copy = await openTestDbFromBytes(shared);
	expect((await createRepos(copy).cards.list()).map((c) => c.front)).toEqual(['hola']);
	expect(await copy.all('SELECT key FROM local_meta')).toEqual([{ key: 'schema_version' }]);
	// The device itself keeps the key.
	expect(await repos.meta.get('ai_api_key')).toBe('sk-ant-secret-123');
});
