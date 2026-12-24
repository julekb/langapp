/** The one way to create cards: used by hand adding, CSV import, notes import and Talk. */
import type { SqlRunner } from '../db/db';
import { createRepos } from '../db/repos';
import type { Card, CardInput } from '../db/types';
import { createInitialState } from '../srs';
import { cardKey } from './duplicates';

export type NewCard = CardInput & {
	/** Add even if the word is already a card (the user asked for it). */
	allowDuplicate?: boolean;
};

export interface AddCardsResult {
	added: Card[];
	/** Inputs left out because the word is already a card or came earlier in the list. */
	skipped: NewCard[];
}

/** Fronts of all live cards, for duplicate checks. */
export async function existingFronts(db: SqlRunner): Promise<string[]> {
	const rows = await db.all<{ front: string }>('SELECT front FROM cards WHERE deleted_at IS NULL');
	return rows.map((r) => r.front);
}

/**
 * Create cards with their initial scheduling state in one transaction: all or nothing.
 * Inside another transaction, pass its runner and it joins it.
 */
export async function addCards(
	db: SqlRunner,
	inputs: NewCard[],
	options: { now?: () => number } = {}
): Promise<AddCardsResult> {
	const now = options.now ?? Date.now;
	return db.transaction(async (tx) => {
		const seen = new Set((await existingFronts(tx)).map(cardKey));
		const result: AddCardsResult = { added: [], skipped: [] };
		let createdAt = 0;
		const repos = createRepos(tx, { now: () => createdAt });
		for (const input of inputs) {
			const key = cardKey(input.front);
			if (seen.has(key) && !input.allowDuplicate) {
				result.skipped.push(input);
				continue;
			}
			seen.add(key);
			const time = now();
			// Strictly increasing, so new cards are introduced in the order given.
			createdAt = Math.max(time, createdAt + 1);
			const card = await repos.cards.create(input);
			await repos.cardState.save({ card_id: card.id, side: 'front', ...createInitialState(time) });
			result.added.push(card);
		}
		return result;
	});
}
