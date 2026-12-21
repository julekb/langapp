import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';
import type { Db } from '../db/db';

const state = vi.hoisted(() => ({ repos: null as Repos | null, db: null as Db | null }));
vi.mock('#lib/db/index.js', () => ({ getRepos: async () => state.repos }));

const { latestOpenConversation } = await import('./index');

let clock = 0;

beforeEach(async () => {
	clock = 1_000;
	state.db = await openTestDb();
	state.repos = createRepos(state.db, { now: () => clock });
});

/** Creates a conversation at the current clock time and returns its id. */
async function conv(title: string, extra: { summary?: unknown } = {}): Promise<string> {
	const repos = state.repos!;
	const c = await repos.conversations.create({ topic_kind: 'custom', title });
	if (extra.summary !== undefined) await repos.conversations.finish(c.id, extra.summary);
	return c.id;
}

async function say(id: string, role: 'user' | 'assistant', content: string, at: number) {
	clock = at;
	await state.repos!.conversations.appendMessage(id, { role, content });
}

describe('latestOpenConversation', () => {
	it('is null when there are no conversations', async () => {
		expect(await latestOpenConversation()).toBeNull();
	});

	it('is null when the tutor has spoken but the learner has not', async () => {
		const id = await conv('Opening only');
		await say(id, 'assistant', 'Hola', 2_000);
		expect(await latestOpenConversation()).toBeNull();
	});

	it('returns the open conversation with its count and last message time', async () => {
		const id = await conv('Ordering food');
		await say(id, 'assistant', 'Hola', 2_000);
		await say(id, 'user', 'Quiero una pizza', 3_000);
		await say(id, 'assistant', '¿Qué tamaño?', 4_500);
		expect(await latestOpenConversation()).toEqual({
			id,
			title: 'Ordering food',
			messageCount: 3,
			lastMessageAt: 4_500
		});
	});

	it('skips a finished conversation and returns the one before it', async () => {
		const older = await conv('Older');
		await say(older, 'user', 'Hola', 2_000);
		clock = 3_000;
		const newer = await conv('Newer');
		await say(newer, 'user', 'Buenos días', 4_000);
		await state.repos!.conversations.finish(newer, { words: [] });
		expect((await latestOpenConversation())?.id).toBe(older);
	});

	it('skips a deleted conversation', async () => {
		const gone = await conv('Deleted');
		await say(gone, 'user', 'Hola', 2_000);
		await state.repos!.conversations.softDelete(gone);
		expect(await latestOpenConversation()).toBeNull();
	});

	it('does not count deleted messages', async () => {
		const id = await conv('Edited');
		await say(id, 'user', 'Hola', 2_000);
		const extra = await state.repos!.conversations.appendMessage(id, {
			role: 'assistant',
			content: 'x'
		});
		await state.db!.run('UPDATE conversation_messages SET deleted_at = ? WHERE id = ?', [
			5_000,
			extra.id
		]);
		expect((await latestOpenConversation())?.messageCount).toBe(1);
	});
});
