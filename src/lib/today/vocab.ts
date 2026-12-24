/**
 * "Your words" numbers for Today: the total, new this week and stage counts.
 * Pure functions plus one loader; no UI code.
 *
 * Stages come from the FSRS state: Known = Review, Learning = Learning or
 * Relearning, New = never reviewed. Of the two sides of a card, the better known one counts.
 */
import { createRepos, type SqlRunner } from '#lib/db/index.js';
import { CardStateKind } from '#lib/srs/index.js';

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;

export interface VocabCardInfo {
	id: string;
	created_at: number;
}
export interface VocabStateInfo {
	card_id: string;
	state: number;
}
export interface VocabStats {
	total: number;
	known: number;
	learning: number;
	newCount: number;
	/** Words added in the last 7 days. */
	addedThisWeek: number;
}

export function vocabStats(
	cards: VocabCardInfo[],
	states: VocabStateInfo[],
	now: number
): VocabStats {
	const rank = (s: number) => (s === CardStateKind.Review ? 2 : s === CardStateKind.New ? 0 : 1);
	const current = new Map<string, number>();
	for (const { card_id, state } of states) {
		const known = current.get(card_id);
		if (known === undefined || rank(state) > rank(known)) current.set(card_id, state);
	}

	let known = 0;
	let learning = 0;
	for (const c of cards) {
		const s = current.get(c.id) ?? CardStateKind.New;
		if (s === CardStateKind.Review) known++;
		else if (s === CardStateKind.Learning || s === CardStateKind.Relearning) learning++;
	}

	return {
		total: cards.length,
		known,
		learning,
		newCount: cards.length - known - learning,
		addedThisWeek: cards.filter((c) => c.created_at > now - WEEK).length
	};
}

export async function loadVocabStats(db: SqlRunner, now: number): Promise<VocabStats> {
	const repos = createRepos(db);
	const [cards, fronts, backs] = await Promise.all([
		repos.cards.list(),
		repos.cardState.listAll(),
		repos.cardStateBack.listAll()
	]);
	return vocabStats(cards, [...fronts, ...backs], now);
}
