/**
 * "Your words" numbers for Today: the total, new this week and stage counts.
 * Pure functions plus one loader; no UI code.
 *
 * Stages come from the FSRS state: Known = Review, Learning = Learning or
 * Relearning, New = never reviewed.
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
	const current = new Map(states.map((s) => [s.card_id, s.state]));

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
	const [cards, states] = await Promise.all([repos.cards.list(), repos.cardState.listAll()]);
	return vocabStats(cards, states, now);
}
