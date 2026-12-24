/** Removing duplicates the user confirmed, undoing that, and remembering "not duplicates". */
import type { SqlRunner } from '../db/db';
import { createRepos, type Repos } from '../db/repos';
import type { Card, CardSide, CardState } from '../db/types';
import { createInitialState } from '../srs';
import type { DuplicateGroup } from './find-duplicates';

const SIDES: CardSide[] = ['front', 'back'];

export interface MergeChoice {
	keepId: string;
	removeIds: string[];
}

export interface MergeUndo {
	removedIds: string[];
	/** Kept cards and their scheduling as they were before. */
	kept: { card: Card; states: Record<CardSide, CardState | null> }[];
}

/** The state of the card the user knows best; null when none was reviewed. */
export function bestProgress<T extends Pick<CardState, 'state' | 'stability' | 'reps'>>(
	states: T[]
): T | null {
	return states
		.filter((s) => s.state !== 0)
		.reduce<T | null>(
			(best, s) =>
				!best ||
				s.stability > best.stability ||
				(s.stability === best.stability && s.reps > best.reps)
					? s
					: best,
			null
		);
}

/**
 * Deletes the duplicates in one transaction. The kept card gets the best review progress of its
 * group, all tags, and the example, pronunciation and part of speech it was missing.
 */
export async function mergeDuplicates(db: SqlRunner, choices: MergeChoice[]): Promise<MergeUndo> {
	return db.transaction(async (tx) => {
		const { cards, cardState } = createRepos(tx);
		const undo: MergeUndo = { removedIds: [], kept: [] };
		for (const { keepId, removeIds } of choices) {
			// A sync may have deleted cards since the search. Never remove the last one of a group.
			const keep = await cards.get(keepId);
			if (!keep) continue;
			const others = (
				await Promise.all(removeIds.filter((id) => id !== keepId).map((id) => cards.get(id)))
			).filter((c) => c !== null);
			if (!others.length) continue;

			undo.kept.push({
				card: keep,
				states: {
					front: await cardState.get(keepId, 'front'),
					back: await cardState.get(keepId, 'back')
				}
			});

			const all = [keep, ...others];
			const firstFilled = (field: 'example' | 'pronunciation' | 'part_of_speech') =>
				all.find((c) => c[field].trim())?.[field] ?? '';
			await cards.update(keepId, {
				tags: [...new Set(all.flatMap((c) => c.tags))],
				example: firstFilled('example'),
				pronunciation: firstFilled('pronunciation'),
				part_of_speech: firstFilled('part_of_speech')
			});
			// Each direction has its own progress.
			for (const side of SIDES) {
				const states = await Promise.all(all.map((c) => cardState.get(c.id, side)));
				const best = bestProgress(states.filter((s) => s !== null));
				if (best && best.card_id !== keepId) await cardState.save({ ...best, card_id: keepId });
			}

			for (const card of others) {
				if (await cards.softDelete(card.id)) undo.removedIds.push(card.id);
			}
		}
		return undo;
	});
}

export async function undoMerge(db: SqlRunner, undo: MergeUndo, now = Date.now()): Promise<void> {
	await db.transaction(async (tx) => {
		const { cards, cardState } = createRepos(tx);
		for (const id of undo.removedIds) await cards.restore(id);
		for (const { card, states } of undo.kept) {
			const { tags, example, pronunciation, part_of_speech } = card;
			await cards.update(card.id, { tags, example, pronunciation, part_of_speech });
			for (const side of SIDES) {
				await cardState.save(
					states[side] ?? { card_id: card.id, side, ...createInitialState(now) }
				);
			}
		}
	});
}

/** Synced setting: pairs of card ids the user said are not duplicates. */
export const NOT_DUPLICATES_KEY = 'notDuplicates';

const pairsOf = (ids: string[]): string[] => {
	const sorted = [...ids].sort();
	return sorted.flatMap((a, i) => sorted.slice(i + 1).map((b) => `${a} ${b}`));
};

async function readPairs(repos: Pick<Repos, 'settings'>): Promise<Set<string>> {
	const stored = await repos.settings.get<unknown>(NOT_DUPLICATES_KEY);
	return new Set(Array.isArray(stored) ? stored.filter((p) => typeof p === 'string') : []);
}

/** Remembers (or, with `value` false, forgets) that these cards are not duplicates. */
export async function setNotDuplicates(
	db: SqlRunner,
	ids: string[],
	value: boolean
): Promise<void> {
	await db.transaction(async (tx) => {
		const repos = createRepos(tx);
		const pairs = await readPairs(repos);
		for (const p of pairsOf(ids)) {
			if (value) pairs.add(p);
			else pairs.delete(p);
		}
		await repos.settings.set(NOT_DUPLICATES_KEY, [...pairs]);
	});
}

/** Leaves out groups where the user already said that no two cards are duplicates. */
export async function withoutDismissed(
	repos: Pick<Repos, 'settings'>,
	groups: DuplicateGroup[]
): Promise<DuplicateGroup[]> {
	const pairs = await readPairs(repos);
	return groups.filter((g) => !pairsOf(g.ids).every((p) => pairs.has(p)));
}
