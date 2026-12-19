/**
 * "Your words" numbers for Today: totals, stage counts and weekly growth.
 * Pure functions plus one loader; no UI code.
 *
 * Stages come from the FSRS state: Known = Review, Learning = Learning or
 * Relearning, New = never reviewed.
 */
import { createRepos, type SqlRunner } from '#lib/db/index.js';
import { CardStateKind } from '#lib/srs/index.js';

const DAY = 24 * 60 * 60 * 1000;
const WEEK = 7 * DAY;
export const GROWTH_WEEKS = 12;

export interface VocabCardInfo {
	id: string;
	created_at: number;
}
export interface VocabStateInfo {
	card_id: string;
	state: number;
}
export interface VocabLogInfo {
	card_id: string;
	/** State before the review. */
	state: number;
	reviewed_at: number;
}

export interface VocabStats {
	total: number;
	known: number;
	learning: number;
	newCount: number;
	/** Words added in the last 7 days. */
	addedThisWeek: number;
	/** Week ends, oldest first; the last one is `now`. */
	growth: { at: number; all: number; known: number }[];
}

export function vocabStats(
	cards: VocabCardInfo[],
	states: VocabStateInfo[],
	logs: VocabLogInfo[],
	now: number,
	weeks = GROWTH_WEEKS
): VocabStats {
	const ids = new Set(cards.map((c) => c.id));
	const current = new Map(states.map((s) => [s.card_id, s.state]));

	let known = 0;
	let learning = 0;
	for (const c of cards) {
		const s = current.get(c.id) ?? CardStateKind.New;
		if (s === CardStateKind.Review) known++;
		else if (s === CardStateKind.Learning || s === CardStateKind.Relearning) learning++;
	}

	// State after each review: the next log's "before" state, or the current state for the last one.
	const byCard = new Map<string, VocabLogInfo[]>();
	for (const l of logs) {
		if (!ids.has(l.card_id)) continue;
		const list = byCard.get(l.card_id) ?? [];
		list.push(l);
		byCard.set(l.card_id, list);
	}
	const timelines = new Map<string, { at: number; state: number }[]>();
	for (const [id, list] of byCard) {
		list.sort((a, b) => a.reviewed_at - b.reviewed_at);
		timelines.set(
			id,
			list.map((l, i) => ({
				at: l.reviewed_at,
				state: i + 1 < list.length ? list[i + 1].state : (current.get(id) ?? l.state)
			}))
		);
	}

	const growth: VocabStats['growth'] = [];
	for (let w = weeks - 1; w >= 0; w--) {
		const at = now - w * WEEK;
		let all = 0;
		let knownAt = 0;
		for (const c of cards) {
			if (c.created_at > at) continue;
			all++;
			const tl = timelines.get(c.id);
			if (!tl) continue;
			let state: number = CardStateKind.New;
			for (const step of tl) {
				if (step.at > at) break;
				state = step.state;
			}
			if (state === CardStateKind.Review) knownAt++;
		}
		growth.push({ at, all, known: knownAt });
	}

	return {
		total: cards.length,
		known,
		learning,
		newCount: cards.length - known - learning,
		addedThisWeek: cards.filter((c) => c.created_at > now - WEEK).length,
		growth
	};
}

/** SVG area path for one series, in a `width` x `height` box scaled to `max`. */
export function areaPath(values: number[], max: number, width: number, height: number): string {
	if (values.length === 0) return '';
	const scale = max > 0 ? (height - 2) / max : 0;
	const step = values.length > 1 ? width / (values.length - 1) : 0;
	const y = (v: number) => (height - v * scale).toFixed(1);
	let d = `M0 ${height}`;
	values.forEach((v, i) => (d += ` L${(i * step).toFixed(1)} ${y(v)}`));
	if (values.length === 1) d += ` L${width} ${y(values[0])}`;
	return `${d} L${width} ${height} Z`;
}

export async function loadVocabStats(db: SqlRunner, now: number): Promise<VocabStats> {
	const repos = createRepos(db);
	const [cards, states, logs] = await Promise.all([
		repos.cards.list(),
		repos.cardState.listAll(),
		repos.reviewLogs.listBetween(0, now + 1)
	]);
	return vocabStats(cards, states, logs, now);
}
