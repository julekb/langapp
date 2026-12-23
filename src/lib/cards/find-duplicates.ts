/**
 * Finds cards that teach the same word twice. Claude decides; the app adds plain exact matches,
 * so something useful is shown even without Claude. Nothing is deleted here.
 */
import type { AiProvider, JsonSchema } from '#lib/ai/index.js';
import type { Card } from '../db/types';
import { cardKey } from './duplicates';

type Word = Pick<Card, 'id' | 'front' | 'back'>;

export interface DuplicateGroup {
	/** Two or more card ids. */
	ids: string[];
	/** The card that is best to keep, or null when Claude did not say. */
	keep: string | null;
	/** Why they are duplicates, in the learner's language. */
	reason: string;
}

export interface FindResult {
	groups: DuplicateGroup[];
	/** Set when Claude could not check every card: the groups are then incomplete. */
	error: unknown;
}

/** Cards per request: small enough that the answer is never cut off. */
export const BATCH_SIZE = 300;
/** Cards repeated from the previous request, so neighbours are not split up. */
export const BATCH_OVERLAP = 20;

export const DUPLICATES_SCHEMA: JsonSchema = {
	type: 'object',
	properties: {
		groups: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					cards: { type: 'array', items: { type: 'integer' } },
					keep: { type: 'integer' },
					reason: { type: 'string' }
				},
				required: ['cards', 'keep', 'reason'],
				additionalProperties: false
			}
		}
	},
	required: ['groups'],
	additionalProperties: false
};

interface Reply {
	groups: { cards: number[]; keep: number; reason: string }[];
}

const LANGUAGE_NAMES: Record<string, string> = {
	en: 'English',
	pl: 'Polish',
	de: 'German',
	fr: 'French'
};

export function buildDuplicatesSystem(nativeLanguage: string): string {
	return [
		'You check a deck of Spanish flashcards for duplicates: cards that make the learner study the same word with the same meaning twice.',
		'Each line is one card: number, front, back.',
		'Return only JSON of this shape:',
		'{ "groups": [{ "cards": number[], "keep": number, "reason": string }] }',
		'Duplicates are the same word or phrase with the same meaning, where the cards differ only in:',
		'- the article ("casa" and "la casa"), upper or lower case, punctuation, a missing accent or a typo;',
		'- singular and plural, or masculine and feminine, of the same word ("cansado" and "cansada");',
		'- the wording or language of the back ("the car" and "car, automobile").',
		'These are NOT duplicates:',
		'- different words with a similar meaning ("coche" and "carro");',
		'- one word with different meanings ("banco": bank, and "banco": bench);',
		'- different forms of a verb ("ser" and "soy"), or a verb and its reflexive form with another meaning ("ir" and "irse");',
		'- a word and a longer phrase that contains it; related words such as "trabajo" and "trabajar";',
		'- words that only an accent or an article tells apart ("si" and "sí", "el papa" and "la papa").',
		'When you are not sure, leave the cards out: the learner may delete what you list.',
		'- cards: the numbers of all cards in the group, two or more. A card is in at most one group.',
		'- keep: the number of the best card to keep: correct spelling, noun with its article, clearest back.',
		`- reason: at most 8 words in ${LANGUAGE_NAMES[nativeLanguage] ?? nativeLanguage}, for example "Same noun, one without the article".`,
		'Use an empty array when there are no duplicates.'
	].join('\n');
}

/** Sort key that puts similar fronts next to each other: no accents, article or punctuation. */
function sortKey(front: string): string {
	return cardKey(front)
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.replace(/^[^\p{L}\p{N}]+/u, '')
		.replace(/^(el|la|los|las|un|una|unos|unas) /, '');
}

/** The cards in the order they are sent, cut into overlapping batches. */
export function makeBatches<T extends Word>(cards: T[]): T[][] {
	const sorted = cards
		.map((card) => ({ card, key: sortKey(card.front) }))
		.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.card.id < b.card.id ? -1 : 1))
		.map((x) => x.card);
	const batches: T[][] = [];
	for (let start = 0; ; start += BATCH_SIZE - BATCH_OVERLAP) {
		batches.push(sorted.slice(start, start + BATCH_SIZE));
		if (start + BATCH_SIZE >= sorted.length) return batches;
	}
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

const buildMessage = (batch: Word[]) =>
	batch.map((c, i) => `${i + 1}. ${oneLine(c.front)} | ${oneLine(c.back)}`).join('\n');

/** Turns card numbers into ids; drops numbers that do not exist and groups that are too small. */
function readReply(reply: Reply, batch: Word[]): DuplicateGroup[] {
	const idOf = (n: number): string | undefined => batch[n - 1]?.id;
	return reply.groups
		.map((g) => {
			const ids = [...new Set(g.cards.map(idOf).filter((id) => id !== undefined))];
			const keep = idOf(g.keep);
			return { ids, keep: keep && ids.includes(keep) ? keep : null, reason: g.reason.trim() };
		})
		.filter((g) => g.ids.length > 1);
}

function groupBy(cards: Word[], keyOf: (c: Word) => string, reason: string): DuplicateGroup[] {
	const byKey = new Map<string, string[]>();
	for (const c of cards) {
		const key = keyOf(c);
		byKey.set(key, [...(byKey.get(key) ?? []), c.id]);
	}
	return [...byKey.values()]
		.filter((ids) => ids.length > 1)
		.map((ids) => ({ ids, keep: null, reason }));
}

/** Joins groups that share a card. The first group's reason and choice win. */
export function joinGroups(groups: DuplicateGroup[]): DuplicateGroup[] {
	let out: DuplicateGroup[] = [];
	for (const group of groups) {
		const touching = out.filter((g) => g.ids.some((id) => group.ids.includes(id)));
		if (!touching.length) {
			out.push(group);
			continue;
		}
		const all = [...touching, group];
		const joined: DuplicateGroup = {
			ids: [...new Set(all.flatMap((g) => g.ids))],
			keep: all.find((g) => g.keep)?.keep ?? null,
			reason: touching[0].reason
		};
		out = out.filter((g) => !touching.includes(g) || g === touching[0]);
		out[out.indexOf(touching[0])] = joined;
	}
	return out;
}

export interface FindOptions {
	getAi: () => Promise<Pick<AiProvider, 'complete'>>;
	nativeLanguage: string;
	/** Called with how many of the cards have been checked. */
	onProgress?: (checked: number) => void;
	/** Aborting stops before the next request. */
	signal?: AbortSignal;
}

/** Never throws for a failed AI request: see `FindResult.error`. */
export async function findDuplicates(cards: Word[], options: FindOptions): Promise<FindResult> {
	const found: DuplicateGroup[] = [];
	let error: unknown = null;
	if (cards.length > 1) {
		try {
			const ai = await options.getAi();
			let checked = 0;
			for (const batch of makeBatches(cards)) {
				if (options.signal?.aborted) break;
				const reply = await ai.complete<Reply>({
					task: 'findDuplicates',
					system: buildDuplicatesSystem(options.nativeLanguage),
					messages: [{ role: 'user', content: buildMessage(batch) }],
					schema: DUPLICATES_SCHEMA
				});
				found.push(...readReply(reply, batch));
				checked += batch.length - (checked ? BATCH_OVERLAP : 0);
				options.onProgress?.(checked);
			}
		} catch (e) {
			error = e;
		}
	}
	const exact = groupBy(
		cards,
		(c) => JSON.stringify([cardKey(c.front), cardKey(c.back)]),
		'Same front and back'
	);
	// The same front can have two meanings. Claude can tell; without it, show them all.
	const sameFront = error ? groupBy(cards, (c) => cardKey(c.front), 'Same front') : [];
	return { groups: joinGroups([...found, ...exact, ...sameFront]), error };
}
