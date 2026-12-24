import { describe, expect, it, vi } from 'vitest';
import { AiError, setAiProviderForTests, type AiProvider } from '../ai';
import { createRepos } from '../db/repos';
import { openTestDb } from '../db/testing';

const db = await openTestDb();
const repos = createRepos(db);
vi.mock('#lib/db/index.js', () => ({ getRepos: async () => repos, openMainDb: async () => db }));

const summary = await import('./summary');
const chat = await import('./chat');
const { buildTutorSystem } = await import('./prompts');

const good = {
	mistakes: [{ wrong: 'Soy cansado', right: 'Estoy cansado', explanation: 'Estado temporal' }],
	new_words: [
		{ front: ' el perro ', back: 'dog', example: 'El perro come.' },
		{ front: 'La Casa', back: 'house', example: 'Mi casa.' }
	],
	next_steps: ['Practise estar', ' ']
};

describe('parseSummary', () => {
	it('accepts and trims a valid summary', () => {
		const s = summary.parseSummary(good);
		expect(s.new_words[0].front).toBe('el perro');
		expect(s.next_steps).toEqual(['Practise estar']);
	});
	it('rejects malformed input', () => {
		expect(() => summary.parseSummary({ ...good, mistakes: [{ wrong: 'a' }] })).toThrow(AiError);
		expect(() => summary.parseSummary({})).toThrow(AiError);
	});
	it('readSummary returns null for nothing or junk', () => {
		expect(summary.readSummary(null)).toBeNull();
		expect(summary.readSummary({ x: 1 })).toBeNull();
		expect(summary.readSummary(good)).not.toBeNull();
	});
});

describe('finishAndSummarize', () => {
	it('saves the summary on the conversation', async () => {
		const conv = await repos.conversations.create({ topic_kind: 'custom', title: 'T' });
		await repos.conversations.appendMessage(conv.id, { role: 'assistant', content: 'Hola' });
		await repos.conversations.appendMessage(conv.id, { role: 'user', content: 'Soy cansado' });
		await repos.conversations.appendMessage(conv.id, {
			role: 'assistant',
			content: '[[Soy cansado => Estoy cansado]]\n¿Por qué?'
		});
		const seen: { task: string; content: string }[] = [];
		const ai: AiProvider = {
			async complete(o) {
				seen.push({ task: o.task, content: o.messages[0].content });
				return good as never;
			},
			async *stream() {}
		};
		setAiProviderForTests(ai);
		const out = await summary.finishAndSummarize(conv.id);
		setAiProviderForTests(null);
		expect(seen[0].task).toBe('conversationSummary');
		expect(seen[0].content).toContain('Learner: Soy cansado\nTutor: ¿Por qué?');
		expect(seen[0].content).not.toMatch(/\[\[|=>/);
		expect(out.mistakes).toHaveLength(1);
		const saved = await repos.conversations.get(conv.id);
		expect(summary.readSummary(saved?.summary)).toEqual(out);
	});
});

describe('new words as cards', () => {
	it('marks duplicates and adds only fresh words with tag and source', async () => {
		await repos.cards.create({ front: 'la casa', back: 'house' });
		const marked = await summary.markDuplicateWords(good.new_words);
		expect(marked.map((w) => w.duplicate)).toEqual([false, true]);
		const n = await summary.addWordsAsCards(good.new_words, 'My chat');
		expect(n).toBe(1);
		const talk = await repos.cards.list({ tag: 'talk' });
		expect(talk).toHaveLength(1);
		expect(talk[0]).toMatchObject({ front: 'el perro', source: 'My chat' });
		expect(await repos.cardState.get(talk[0].id, 'front')).not.toBeNull();
		expect(await summary.addWordsAsCards(good.new_words, 'My chat')).toBe(0);
	});
});

describe('check-in material', () => {
	const NOW = Date.UTC(2026, 11, 19);
	const log = (card_id: string, rating: number, reviewed_at: number) =>
		repos.reviewLogs.append({
			card_id,
			rating,
			state: 2,
			due: reviewed_at,
			stability: 1,
			difficulty: 1,
			elapsed_days: 0,
			last_elapsed_days: 0,
			scheduled_days: 0,
			learning_steps: 0,
			reviewed_at,
			duration_ms: 1
		});

	it('collects lapsed cards, topics and writing mistakes', async () => {
		const hard = await repos.cards.create({ front: 'difícil', back: 'hard' });
		const old = await repos.cards.create({ front: 'viejo', back: 'old' });
		const easy = await repos.cards.create({ front: 'fácil', back: 'easy' });
		await log(hard.id, 1, NOW - 86_400_000);
		await log(old.id, 1, NOW - 30 * 86_400_000);
		await log(easy.id, 4, NOW - 86_400_000);
		const note = await repos.notes.create({ title: 'N', text: 't' });
		await repos.topics.createMany([{ name: 'Ser', summary: 's', examples: [], note_id: note.id }]);
		await repos.writingAttempts.create({
			kind: 'free',
			prompt: 'p',
			answer: 'a',
			feedback: {
				corrected: 'c',
				ok: false,
				mistakes: [{ wrong: 'grando', right: 'grande', explanation: 'e' }],
				tip: 't'
			}
		});
		const m = await chat.loadTopicMaterial({ kind: 'checkin' }, NOW);
		if (m.kind !== 'checkin') throw new Error('kind');
		expect(m.words).toEqual([{ front: 'difícil', back: 'hard' }]);
		expect(m.topics).toEqual(['Ser (s)']);
		expect(m.mistakes).toEqual([{ wrong: 'grando', right: 'grande' }]);
		const sys = buildTutorSystem({
			language: 'es-ES',
			nativeLanguage: 'pl',
			level: 'B1',
			topic: m
		});
		expect(sys).toContain('5 short questions');
		expect(sys).toContain('tap Finish');
		expect(sys).toContain('grando -> grande');
	});
});
