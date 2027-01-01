import { describe, expect, it, vi } from 'vitest';
import { AiError, setAiProviderForTests, type AiProvider, type StreamOptions } from '../ai';
import { createRepos } from '../db/repos';
import { openTestDb } from '../db/testing';

const repos = createRepos(await openTestDb());
vi.mock('#lib/db/index.js', () => ({ getRepos: async () => repos }));

const chat = await import('./chat');
const { splitReply } = await import('./corrections');
const { buildTutorSystem, MAX_NOTE_CHARS } = await import('./prompts');

const base = { language: 'es-ES', nativeLanguage: 'pl', level: 'B1' };

it('gives the tutor the words that Today counts, also a card that has no review state yet', async () => {
	const card = await repos.cards.create({ front: 'la mesa', back: 'table' });
	const { todayQueueFrom } = await import('../review/session');
	const now = Date.now();
	const queue = await todayQueueFrom(repos, now);
	// Both directions are due, but the tutor gets the word once.
	expect(queue.map((q) => q.card.id)).toEqual([card.id, card.id]);
	const material = await chat.loadTopicMaterial({ kind: 'vocab' }, now);
	expect(material).toMatchObject({ words: [{ front: 'la mesa', back: 'table' }] });
	await repos.cards.softDelete(card.id);
});

it('works in the words that came from a note, even after their source was edited', async () => {
	const note = await repos.notes.create({ title: 'Clase 1', text: 't' });
	const mine = await repos.cards.create({ front: 'el pan', back: 'bread', note_id: note.id });
	await repos.cards.update(mine.id, { source: 'bakery' });
	const other = await repos.cards.create({ front: 'la sal', back: 'salt', source: 'Clase 1' });
	const material = await chat.loadTopicMaterial({ kind: 'vocab', ref: `note:${note.id}` });
	expect(material).toEqual({
		kind: 'vocab',
		label: 'Clase 1',
		words: [{ front: 'el pan', back: 'bread' }]
	});
	for (const c of [mine, other]) await repos.cards.softDelete(c.id);
	await repos.notes.softDelete(note.id);
});

describe('buildTutorSystem', () => {
	it('sets language, level, rules and opening', () => {
		const s = buildTutorSystem({ ...base, topic: { kind: 'custom', text: 'el subjuntivo' } });
		expect(s).toContain('Spanish');
		expect(s).toContain('Polish');
		expect(s).toContain('B1');
		expect(s).toContain('2 to 4');
		expect(s).toContain('one question at a time');
		expect(s).toContain('open the conversation');
		expect(s).toContain('el subjuntivo');
	});
	it('asks for corrections as marks before the reply, not inside it', () => {
		const s = buildTutorSystem({ ...base, topic: { kind: 'custom', text: 'x' } });
		expect(s).toContain('[[wrong => right]]');
		expect(s).toContain('at most 2');
		expect(s).toContain('Do not correct');
		expect(s).not.toContain('inside your reply');
		// The example in the prompt is one the app can read.
		expect(splitReply('[[wrong => right]]').corrections).toHaveLength(1);
	});
	it('lists vocab words', () => {
		const s = buildTutorSystem({
			...base,
			topic: { kind: 'vocab', words: [{ front: 'perro', back: 'dog' }] }
		});
		expect(s).toContain('- perro = dog');
	});
	it('describes a grammar topic', () => {
		const s = buildTutorSystem({
			...base,
			topic: { kind: 'grammar', name: 'Pretérito', summary: 'Past tense', examples: ['Comí pan'] }
		});
		expect(s).toContain('"Pretérito"');
		expect(s).toContain('Past tense');
		expect(s).toContain('- Comí pan');
	});
	it('truncates long class notes and lists topics', () => {
		const s = buildTutorSystem({
			...base,
			topic: {
				kind: 'last_class',
				title: 'Clase 1',
				text: 'x'.repeat(MAX_NOTE_CHARS + 500),
				topics: ['Ser vs estar']
			}
		});
		expect(s).toContain('Clase 1');
		expect(s).toContain('Ser vs estar');
		expect(s).not.toContain('x'.repeat(MAX_NOTE_CHARS + 1));
	});
	it('handles the check-in placeholder', () => {
		const s = buildTutorSystem({
			...base,
			topic: { kind: 'checkin', words: [{ front: 'casa', back: 'house' }] }
		});
		expect(s).toContain('check-in');
		expect(s).toContain('casa');
	});
});

function fake(reply: string[], seen: StreamOptions[] = [], fail?: AiError): AiProvider {
	return {
		async complete() {
			throw new Error('unused');
		},
		async *stream(opts: StreamOptions) {
			seen.push(opts);
			for (const d of reply) {
				if (opts.signal?.aborted) return;
				yield d;
			}
			if (fail) throw fail;
		}
	};
}

describe('chat flow', () => {
	it('starts, streams the opening, then replies to the learner', async () => {
		const seen: StreamOptions[] = [];
		setAiProviderForTests(fake(['Hola', ', ¿qué tal?'], seen));
		const conv = await chat.startConversation({ kind: 'custom', ref: ' viajes ' });
		expect(conv.topic_ref).toBe('viajes');
		const deltas: string[] = [];
		const first = await chat.streamReply(conv.id, (t) => deltas.push(t));
		expect(first?.content).toBe('Hola, ¿qué tal?');
		expect(deltas).toEqual(['Hola', 'Hola, ¿qué tal?']);
		expect(seen[0].messages).toEqual([{ role: 'user', content: '(start)' }]);
		expect(seen[0].task).toBe('conversation');

		await chat.sendUserMessage(conv.id, ' bien ');
		await chat.streamReply(conv.id, () => {});
		expect(seen[1].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
		expect(seen[1].messages[0].content).toBe('(start)');
		const saved = await repos.conversations.get(conv.id);
		expect(saved?.messages.map((m) => m.content)).toEqual([
			'Hola, ¿qué tal?',
			'bien',
			'Hola, ¿qué tal?'
		]);
		setAiProviderForTests(null);
	});

	it('stores a reply with corrections as received and sends it back to the tutor', async () => {
		const raw = '[[yo quiere => yo quiero]]\nVale.';
		const seen: StreamOptions[] = [];
		setAiProviderForTests(fake(['[[yo quiere', ' => yo quiero]]\nVale.'], seen));
		const conv = await chat.startConversation({ kind: 'custom', ref: 'x' });
		await chat.sendUserMessage(conv.id, 'yo quiere pizza');
		expect((await chat.streamReply(conv.id, () => {}))?.content).toBe(raw);
		await chat.sendUserMessage(conv.id, 'sí');
		await chat.streamReply(conv.id, () => {});
		expect(seen[1].messages[1]).toEqual({ role: 'assistant', content: raw });
		setAiProviderForTests(null);
	});

	it('saves the partial reply on abort', async () => {
		const ctrl = new AbortController();
		setAiProviderForTests(fake(['Uno', ' dos', ' tres']));
		const conv = await chat.startConversation({ kind: 'custom', ref: 'x' });
		const msg = await chat.streamReply(
			conv.id,
			(t) => {
				if (t === 'Uno dos') ctrl.abort();
			},
			ctrl.signal
		);
		expect(msg?.content).toBe('Uno dos');
		setAiProviderForTests(null);
	});

	it('keeps partial text and throws on provider errors', async () => {
		setAiProviderForTests(fake(['Hola'], [], new AiError('rate-limited')));
		const conv = await chat.startConversation({ kind: 'custom', ref: 'x' });
		await expect(chat.streamReply(conv.id, () => {})).rejects.toMatchObject({
			code: 'rate-limited'
		});
		expect((await repos.conversations.get(conv.id))?.messages).toHaveLength(1);
		setAiProviderForTests(null);
	});

	it('loads material per topic from the stores', async () => {
		await expect(chat.loadTopicMaterial({ kind: 'last_class' })).rejects.toThrow('No notes');
		const note = await repos.notes.create({ title: 'Clase', text: 'texto' });
		await repos.topics.createMany([
			{ name: 'Ser', summary: 's', examples: ['a'], note_id: note.id }
		]);
		const lc = await chat.loadTopicMaterial({ kind: 'last_class' });
		expect(lc).toMatchObject({ kind: 'last_class', title: 'Clase', topics: ['Ser (s)'] });
		const [t] = await repos.topics.list();
		expect(await chat.loadTopicMaterial({ kind: 'grammar', ref: t.id })).toMatchObject({
			name: 'Ser'
		});
		await expect(chat.loadTopicMaterial({ kind: 'grammar', ref: 'nope' })).rejects.toThrow();
		await expect(chat.loadTopicMaterial({ kind: 'custom', ref: ' ' })).rejects.toThrow();
		const v = await chat.loadTopicMaterial({ kind: 'vocab' });
		expect(v.kind).toBe('vocab');
	});

	it('toApiMessages starts with a user message', () => {
		expect(chat.toApiMessages([])).toEqual([{ role: 'user', content: '(start)' }]);
		expect(chat.toApiMessages([{ role: 'assistant', content: 'a' }])[0].role).toBe('user');
		expect(chat.toApiMessages([{ role: 'user', content: 'u' }])).toHaveLength(1);
	});
});
