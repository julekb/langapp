/** Conversation summary: schema, prompt, parsing, saving and adding new words as cards. */
import { getAiProvider, validateJson, type JsonSchema } from '#lib/ai/index.js';
import { getRepos } from '#lib/db/index.js';
import { dedupe } from '#lib/notes/index.js';
import { readSettings } from '#lib/settings/index.js';
import { createInitialState } from '#lib/srs/index.js';
import { START_MESSAGE } from './prompts.js';
import { finishConversation, getConversation } from './store.js';

export interface SummaryMistake {
	wrong: string;
	right: string;
	explanation: string;
}
export interface SummaryWord {
	front: string;
	back: string;
	example: string;
}
export interface ConversationSummary {
	mistakes: SummaryMistake[];
	new_words: SummaryWord[];
	next_steps: string[];
}

const str = { type: 'string' };

export const SUMMARY_SCHEMA: JsonSchema = {
	type: 'object',
	properties: {
		mistakes: {
			type: 'array',
			items: {
				type: 'object',
				properties: { wrong: str, right: str, explanation: str },
				required: ['wrong', 'right', 'explanation'],
				additionalProperties: false
			}
		},
		new_words: {
			type: 'array',
			items: {
				type: 'object',
				properties: { front: str, back: str, example: str },
				required: ['front', 'back', 'example'],
				additionalProperties: false
			}
		},
		next_steps: { type: 'array', items: str }
	},
	required: ['mistakes', 'new_words', 'next_steps'],
	additionalProperties: false
};

const LANGUAGE_NAMES: Record<string, string> = {
	'es-ES': 'Spanish',
	en: 'English',
	pl: 'Polish',
	de: 'German',
	fr: 'French'
};
const languageName = (code: string) => LANGUAGE_NAMES[code] ?? code;

export function buildSummarySystem(opts: {
	language: string;
	nativeLanguage: string;
	level: string;
}): string {
	const lang = languageName(opts.language);
	const native = languageName(opts.nativeLanguage);
	return [
		`You review a practice conversation between a ${lang} tutor and a learner (native language ${native}, level ${opts.level}).`,
		'Return only JSON of this shape:',
		'{ "mistakes": [{ "wrong": string, "right": string, "explanation": string }], "new_words": [{ "front": string, "back": string, "example": string }], "next_steps": string[] }',
		`- mistakes: real mistakes the learner made in their own messages (at most 8). wrong is what they wrote, right is the correction in ${lang}, explanation is short and written in ${native}.`,
		`- new_words: useful ${lang} words or phrases that came up and are worth learning (at most 8). front is the ${lang} word (with the article for nouns), back is the meaning in ${native}, example is one short ${lang} sentence.`,
		`- next_steps: 1 to 3 short suggestions in ${native} on what to practise next.`,
		'Use empty arrays when there is nothing to list. Do not invent mistakes.'
	].join('\n');
}

/** Validates and trims a model reply or a stored summary. Throws `AiError` when malformed. */
export function parseSummary(value: unknown): ConversationSummary {
	const out = validateJson<ConversationSummary>(value, SUMMARY_SCHEMA);
	return {
		mistakes: out.mistakes
			.map((m) => ({ wrong: m.wrong.trim(), right: m.right.trim(), explanation: m.explanation }))
			.filter((m) => m.wrong || m.right),
		new_words: out.new_words
			.map((w) => ({ front: w.front.trim(), back: w.back.trim(), example: w.example }))
			.filter((w) => w.front),
		next_steps: out.next_steps.map((s) => s.trim()).filter(Boolean)
	};
}

/** Reads a stored summary; null when missing or not a summary. */
export function readSummary(value: unknown): ConversationSummary | null {
	if (value == null) return null;
	try {
		return parseSummary(value);
	} catch {
		return null;
	}
}

/** Asks the AI for the summary, saves it on the conversation and returns it. */
export async function finishAndSummarize(id: string): Promise<ConversationSummary> {
	const conv = await getConversation(id);
	if (!conv) throw new Error('Conversation not found');
	const repos = await getRepos();
	const settings = await readSettings(repos);
	const transcript = conv.messages
		.filter((m) => m.content !== START_MESSAGE)
		.map((m) => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.content}`)
		.join('\n');
	const ai = await getAiProvider(repos);
	const raw = await ai.complete<unknown>({
		task: 'conversationSummary',
		system: buildSummarySystem({
			language: settings.language,
			nativeLanguage: settings.nativeLanguage,
			level: settings.level
		}),
		messages: [{ role: 'user', content: `Conversation:\n\n${transcript || '(empty)'}` }],
		schema: SUMMARY_SCHEMA
	});
	const summary = parseSummary(raw);
	await finishConversation(id, summary);
	return summary;
}

export interface SummaryWordChoice extends SummaryWord {
	duplicate: boolean;
}

/** Flags new words whose front is already a card (same rule as notes import). */
export async function markDuplicateWords(words: SummaryWord[]): Promise<SummaryWordChoice[]> {
	const { cards } = await getRepos();
	const marked = dedupe(
		words.map((w) => ({ ...w, part_of_speech: '' })),
		await cards.list()
	);
	return marked.map((w) => ({
		front: w.front,
		back: w.back,
		example: w.example,
		duplicate: w.duplicate
	}));
}

/** Saves the words as cards (tag `talk`, source = conversation title) with initial state. Returns how many. */
export async function addWordsAsCards(
	words: SummaryWord[],
	source: string,
	now = Date.now()
): Promise<number> {
	const { cards, cardState } = await getRepos();
	const existing = await cards.list();
	const fresh = dedupe(
		words.map((w) => ({ ...w, part_of_speech: '' })),
		existing
	).filter((w) => !w.duplicate);
	const seen = new Set<string>();
	let added = 0;
	for (const w of fresh) {
		const key = w.front.trim().toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		const card = await cards.create({
			front: w.front.trim(),
			back: w.back.trim(),
			example: w.example,
			source,
			tags: ['talk']
		});
		await cardState.save({ card_id: card.id, ...createInitialState(now) });
		added++;
	}
	return added;
}
