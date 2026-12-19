import { describe, expect, it, vi } from 'vitest';
import { createRepos } from '../db/repos';
import { openTestDb } from '../db/testing';

const repos = createRepos(await openTestDb());
vi.mock('#lib/db/index.js', () => ({ getRepos: async () => repos }));

const talk = await import('./store');

describe('talk store', () => {
	it('runs a conversation through the service', async () => {
		const c = await talk.createConversation({ topic_kind: 'custom', topic_ref: 'viajes' });
		await talk.appendMessage(c.id, { role: 'user', content: 'hola', via: 'voice' });
		await talk.appendMessage(c.id, { role: 'assistant', content: '¡Hola!' });
		await talk.renameConversation(c.id, 'Viajes');
		await talk.finishConversation(c.id, { next_steps: ['repasar'] });
		const got = await talk.getConversation(c.id);
		expect(got?.title).toBe('Viajes');
		expect(got?.messages).toHaveLength(2);
		expect((await talk.listConversations()).map((x) => x.id)).toEqual([c.id]);
		await talk.deleteConversation(c.id);
		expect(await talk.getConversation(c.id)).toBeNull();
		expect(await talk.listConversations()).toEqual([]);
	});
});
