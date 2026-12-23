import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import { openTestDb } from '../db/testing';
import {
	AiError,
	DEFAULT_MODELS,
	getAiProvider,
	getApiKey,
	getModel,
	getModels,
	getProviderName,
	removeApiKey,
	setAiProviderForTests,
	setApiKey,
	setModel,
	setProviderName,
	testKey,
	validateJson,
	trimHistory,
	type AiProvider
} from './index';

let db: Db;
let repos: Repos;
const create = vi.spyOn(Anthropic.Messages.prototype, 'create');

const reply = (text: string, stop_reason = 'end_turn') =>
	({ content: [{ type: 'text', text }], stop_reason }) as never;

const headers = new Headers();
const SCHEMA = {
	type: 'object',
	properties: {
		title: { type: 'string' },
		words: {
			type: 'array',
			items: {
				type: 'object',
				properties: { front: { type: 'string' }, score: { type: 'integer' } },
				required: ['front']
			}
		}
	},
	required: ['title', 'words']
} as const;

async function provider() {
	await setApiKey(repos, 'sk-test');
	return getAiProvider(repos);
}
const call = (p: AiProvider, schema?: typeof SCHEMA) =>
	p.complete<{ title: string }>({
		task: 'notesImport',
		system: 'sys',
		messages: [{ role: 'user', content: 'hi' }],
		schema: schema as never
	});

beforeEach(async () => {
	db = await openTestDb();
	repos = createRepos(db);
	create.mockReset();
});
afterEach(() => setAiProviderForTests(null));

describe('complete', () => {
	it('returns text without a schema and sends the right request', async () => {
		create.mockResolvedValue(reply('hola'));
		const p = await provider();
		expect(await p.complete({ task: 'writingExercise', system: 's', messages: [] })).toBe('hola');
		const body = create.mock.calls[0][0] as unknown as Record<string, unknown>;
		expect(body.model).toBe('claude-haiku-5-5');
		expect(body.max_tokens).toBe(16000);
		expect(body.system).toBe('s');
		expect(body).not.toHaveProperty('temperature');
		expect(body).not.toHaveProperty('thinking');
		expect(body).not.toHaveProperty('output_config');
	});

	it('parses and validates structured output', async () => {
		create.mockResolvedValue(reply('{"title":"T","words":[{"front":"a","score":2}]}'));
		const p = await provider();
		expect(await call(p, SCHEMA)).toEqual({ title: 'T', words: [{ front: 'a', score: 2 }] });
		const body = create.mock.calls[0][0] as { output_config: { format: { type: string } } };
		expect(body.output_config.format.type).toBe('json_schema');
	});

	it.each([
		['not json', 'nope'],
		['missing required key', '{"title":"T"}'],
		['wrong type', '{"title":1,"words":[]}'],
		['nested wrong type', '{"title":"T","words":[{"front":"a","score":1.5}]}'],
		['nested missing key', '{"title":"T","words":[{}]}']
	])('throws bad-output: %s', async (_n, text) => {
		create.mockResolvedValue(reply(text));
		const p = await provider();
		await expect(call(p, SCHEMA)).rejects.toMatchObject({ code: 'bad-output' });
	});

	it('maps stop_reason', async () => {
		const p = await provider();
		create.mockResolvedValue(reply('', 'refusal'));
		await expect(call(p)).rejects.toMatchObject({ code: 'refusal' });
		create.mockResolvedValue(reply('{"title":"T","words":[]}', 'schema_enforcement_failed'));
		await expect(call(p, SCHEMA)).rejects.toMatchObject({ code: 'bad-output' });
		create.mockResolvedValue(reply('{"title"', 'max_tokens'));
		await expect(call(p, SCHEMA)).rejects.toMatchObject({ code: 'too-long' });
	});

	it.each([
		['invalid-key', 'API key not valid', new Anthropic.AuthenticationError(401, {}, 'x', headers)],
		[
			'rate-limited',
			'Rate limited, try again',
			new Anthropic.RateLimitError(429, {}, 'x', headers)
		],
		['offline', 'Offline', new Anthropic.APIConnectionError({ message: 'down' })],
		['unknown', undefined, new Error('boom')]
	])('maps %s errors', async (code, message, err) => {
		create.mockRejectedValue(err);
		const p = await provider();
		const e = await call(p).catch((x) => x);
		expect(e).toBeInstanceOf(AiError);
		expect(e.code).toBe(code);
		if (message) expect(e.message).toBe(message);
	});
});

describe('getAiProvider', () => {
	it('throws no-key without a key', async () => {
		await expect(getAiProvider(repos)).rejects.toMatchObject({ code: 'no-key' });
		await setApiKey(repos, 'k');
		await removeApiKey(repos);
		await expect(getAiProvider(repos)).rejects.toMatchObject({ code: 'no-key' });
	});

	it('uses the chosen model per task', async () => {
		await setModel(repos, 'writingExercise', 'claude-opus-5-6');
		create.mockResolvedValue(reply('x'));
		const p = await provider();
		await p.complete({ task: 'writingExercise', system: '', messages: [] });
		await p.complete({ task: 'notesImport', system: '', messages: [] });
		expect(create.mock.calls.map((c) => (c[0] as { model: string }).model)).toEqual([
			'claude-opus-5-6',
			'claude-sonnet-5-6'
		]);
	});

	it('returns a fake set for tests', async () => {
		const fake: AiProvider = {
			complete: async () => 'fake' as never,
			stream: async function* () {
				yield 'fake';
			}
		};
		setAiProviderForTests(fake);
		expect(await getAiProvider(repos)).toBe(fake);
	});
});

describe('models', () => {
	it('defaults, saves and falls back', async () => {
		expect(await getModels(repos)).toEqual(DEFAULT_MODELS);
		expect(await setModel(repos, 'notesImport', 'claude-haiku-5-5')).toBe('claude-haiku-5-5');
		expect(await getModel(repos, 'notesImport')).toBe('claude-haiku-5-5');
		expect(await repos.settings.get('aiModel.notesImport')).toBe('claude-haiku-5-5');
		// invalid input saves the default; an invalid stored value reads as the default
		expect(await setModel(repos, 'notesImport', 'gpt-4')).toBe('claude-sonnet-5-6');
		await repos.settings.set('aiModel.writingCorrection', 'bogus');
		expect(await getModel(repos, 'writingCorrection')).toBe('claude-sonnet-5-6');
	});

	it('moves a saved older model to its newer version', async () => {
		await repos.settings.set('aiModel.notesImport', 'claude-opus-5-5');
		await repos.settings.set('aiModel.checkIn', 'claude-sonnet-5-5');
		expect(await getModel(repos, 'notesImport')).toBe('claude-opus-5-6');
		expect(await getModel(repos, 'checkIn')).toBe('claude-sonnet-5-6');
	});

	it('provider name is claude only', async () => {
		expect(await getProviderName(repos)).toBe('claude');
		expect(await setProviderName(repos, 'openai')).toBe('claude');
		expect(await repos.settings.get('aiProvider')).toBe('claude');
	});
});

describe('api key', () => {
	it('stores in local_meta, trimmed, and removes', async () => {
		expect(await getApiKey(repos)).toBeNull();
		await setApiKey(repos, '  sk-abc \n');
		expect(await getApiKey(repos)).toBe('sk-abc');
		expect(await repos.meta.get('ai_api_key')).toBe('sk-abc');
		expect((await repos.settings.list()).some((s) => JSON.stringify(s).includes('sk-abc'))).toBe(
			false
		);
		await removeApiKey(repos);
		expect(await getApiKey(repos)).toBeNull();
		expect(await repos.meta.get('ai_api_key')).toBeNull();
	});

	it('treats a stored empty string as no key', async () => {
		await repos.meta.set('ai_api_key', '');
		expect(await getApiKey(repos)).toBeNull();
	});
});

describe('testKey', () => {
	it('is ok with a small Haiku call that leaves room for thinking', async () => {
		create.mockResolvedValue(reply('Hi'));
		expect(await testKey(' sk-1 ')).toEqual({ ok: true });
		const body = create.mock.calls[0][0] as {
			model: string;
			max_tokens: number;
			output_config?: { effort?: string };
		};
		expect(body.model).toBe('claude-haiku-5-5');
		// Thinking counts toward max_tokens; a tiny cap made every check fail.
		expect(body.max_tokens).toBeGreaterThanOrEqual(1024);
		expect(body.output_config?.effort).toBe('low');
	});

	it('is ok when a working key gets a reply cut off at the cap', async () => {
		create.mockResolvedValue({
			content: [{ type: 'thinking', thinking: '' }],
			stop_reason: 'max_tokens'
		} as never);
		expect(await testKey('sk-1')).toEqual({ ok: true });
	});

	it('shows the API message for other HTTP errors', async () => {
		create.mockRejectedValue(
			new Anthropic.BadRequestError(
				400,
				{ type: 'error', error: { type: 'invalid_request_error', message: 'model: bad' } },
				'x',
				headers
			)
		);
		const r = await testKey('sk-1');
		expect(!r.ok && r.error.message).toBe('AI request failed (400): model: bad');
	});

	it('returns the error instead of throwing', async () => {
		create.mockRejectedValue(new Anthropic.AuthenticationError(401, {}, 'x', headers));
		const r = await testKey('bad');
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error.code).toBe('invalid-key');
		const empty = await testKey('  ');
		expect(!empty.ok && empty.error.code).toBe('no-key');
	});
});

describe('validateJson', () => {
	it('accepts enums, nullable types and rejects others', () => {
		const s = {
			type: 'object',
			properties: { k: { enum: ['a', 'b'] }, n: { type: ['string', 'null'] } }
		};
		expect(validateJson({ k: 'a', n: null }, s)).toEqual({ k: 'a', n: null });
		expect(() => validateJson({ k: 'c' }, s)).toThrow(AiError);
		expect(() => validateJson([], s)).toThrow(AiError);
	});
});

describe('stream', () => {
	const stream = vi.spyOn(Anthropic.Messages.prototype, 'stream');
	const delta = (text: string) => ({
		type: 'content_block_delta',
		delta: { type: 'text_delta', text }
	});
	const fakeStream = (events: unknown[], stop_reason = 'end_turn', err?: unknown) =>
		({
			async *[Symbol.asyncIterator]() {
				for (const e of events) yield e;
				if (err) throw err;
			},
			finalMessage: async () => ({ stop_reason })
		}) as never;
	const run = async (p: AiProvider, signal?: AbortSignal) => {
		const out: string[] = [];
		for await (const d of p.stream({
			task: 'conversation',
			system: 'sys',
			messages: [{ role: 'user', content: 'hi' }],
			signal
		}))
			out.push(d);
		return out;
	};
	beforeEach(() => stream.mockReset());

	it('yields text deltas and sends model, cached system and signal', async () => {
		stream.mockReturnValue(
			fakeStream([{ type: 'message_start' }, delta('Ho'), delta('la'), { type: 'message_stop' }])
		);
		const p = await provider();
		const ac = new AbortController();
		expect(await run(p, ac.signal)).toEqual(['Ho', 'la']);
		const [body, opts] = stream.mock.calls[0] as unknown as [
			Record<string, unknown>,
			{ signal: AbortSignal }
		];
		expect(body.model).toBe('claude-haiku-5-5');
		expect(body.system).toEqual([
			{ type: 'text', text: 'sys', cache_control: { type: 'ephemeral' } }
		]);
		expect(opts.signal).toBe(ac.signal);
	});

	it('ends quietly when aborted', async () => {
		const ac = new AbortController();
		stream.mockReturnValue(fakeStream([delta('a')], 'end_turn', new Anthropic.APIUserAbortError()));
		const p = await provider();
		const out: string[] = [];
		for await (const d of p.stream({
			task: 'conversation',
			system: 's',
			messages: [],
			signal: ac.signal
		})) {
			out.push(d);
			ac.abort();
		}
		expect(out).toEqual(['a']);
		const ac2 = new AbortController();
		ac2.abort();
		stream.mockClear();
		expect(await run(p, ac2.signal)).toEqual([]);
		expect(stream).not.toHaveBeenCalled();
	});

	it('throws refusal and too-long after the deltas', async () => {
		const p = await provider();
		stream.mockReturnValue(fakeStream([delta('x')], 'refusal'));
		await expect(run(p)).rejects.toMatchObject({ code: 'refusal' });
		stream.mockReturnValue(fakeStream([delta('x')], 'max_tokens'));
		await expect(run(p)).rejects.toMatchObject({ code: 'too-long' });
	});

	it.each([
		['invalid-key', new Anthropic.AuthenticationError(401, {}, 'no', headers)],
		['rate-limited', new Anthropic.RateLimitError(429, {}, 'slow', headers)],
		['offline', new Anthropic.APIConnectionError({ message: 'x' })],
		['unknown', new Error('boom')]
	])('maps errors to %s', async (code, err) => {
		stream.mockReturnValue(fakeStream([], 'end_turn', err));
		const p = await provider();
		await expect(run(p)).rejects.toMatchObject({ code });
	});

	it('sends only the last 30 messages, starting with a user message', async () => {
		stream.mockReturnValue(fakeStream([delta('ok')]));
		const p = await provider();
		const messages = Array.from({ length: 40 }, (_, i) => ({
			role: i % 2 === 0 ? ('user' as const) : ('assistant' as const),
			content: String(i)
		}));
		for await (const _ of p.stream({ task: 'conversation', system: 's', messages })) void _;
		const sent = (stream.mock.calls[0][0] as { messages: { content: string }[] }).messages;
		expect(sent.map((m) => m.content)).toEqual(messages.slice(10).map((m) => m.content));
	});
});

describe('trimHistory', () => {
	const msgs = (roles: ('user' | 'assistant')[]) =>
		roles.map((role, i) => ({ role, content: `${i}` }));
	it('keeps short histories and drops a leading assistant message', () => {
		expect(trimHistory(msgs(['user', 'assistant']))).toHaveLength(2);
		expect(trimHistory(msgs(['assistant', 'user']))).toHaveLength(1);
		expect(trimHistory([])).toEqual([]);
	});
	it('keeps the last 30', () => {
		const all = msgs(Array.from({ length: 50 }, (_, i) => (i % 2 ? 'assistant' : 'user')));
		const out = trimHistory(all);
		expect(out.length).toBe(30);
		expect(out[0].role).toBe('user');
		expect(out.at(-1)).toBe(all.at(-1));
	});
});

describe('new task defaults', () => {
	it('defaults the conversation tasks to haiku', async () => {
		for (const t of ['conversation', 'conversationSummary', 'checkIn'] as const) {
			expect(DEFAULT_MODELS[t]).toBe('claude-haiku-5-5');
			expect(await getModel(repos, t)).toBe('claude-haiku-5-5');
		}
	});
});
