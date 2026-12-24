/** Card operations for the Cards tab: they combine the card and scheduling repositories. */
import { getRepos, openMainDb, type Card, type CardInput } from '#lib/db/index.js';
import { todayQueue } from '#lib/review/session.js';
import { startOfLocalDay } from '#lib/srs/index.js';
import { addCards } from './add';

export interface CardRowData {
	card: Card;
	/** Epoch ms when the card is next due in either direction, or null when it has no state. */
	due: number | null;
	isNew: boolean;
	/** Reviewed before and due now, in either direction: the same rule as the review queues. */
	isDue: boolean;
}

/**
 * Create a card together with its initial scheduling state.
 * Returns null when the word is already a card and `allowDuplicate` is not set.
 */
export async function createCard(
	input: CardInput,
	now = Date.now(),
	allowDuplicate = false
): Promise<Card | null> {
	const { added } = await addCards(await openMainDb(), [{ ...input, allowDuplicate }], {
		now: () => now
	});
	return added[0] ?? null;
}

export async function updateCard(id: string, input: CardInput): Promise<Card | null> {
	const { cards } = await getRepos();
	return cards.update(id, input);
}

export async function getCard(id: string): Promise<Card | null> {
	const { cards } = await getRepos();
	return cards.get(id);
}

export async function deleteCard(id: string): Promise<void> {
	const { cards } = await getRepos();
	await cards.softDelete(id);
}

export async function restoreCard(id: string): Promise<void> {
	const { cards } = await getRepos();
	await cards.restore(id);
}

export async function listCardRows(
	search: string,
	tag: string,
	now = Date.now()
): Promise<CardRowData[]> {
	const { cards, cardState } = await getRepos();
	const [list, states] = await Promise.all([
		cards.list({ search: search || undefined, tag: tag || undefined }),
		cardState.listAll()
	]);
	const byId = new Map(states.filter((s) => s.side === 'front').map((s) => [s.card_id, s]));
	// The side that is due first counts; a side never reviewed does not, once the other one was.
	for (const back of states.filter((s) => s.side === 'back')) {
		const front = byId.get(back.card_id);
		if (!front || (back.state !== 0 && (front.state === 0 || back.due < front.due)))
			byId.set(back.card_id, back);
	}
	return list.map((card) => {
		const s = byId.get(card.id);
		const isNew = !s || s.state === 0;
		return { card, due: s ? s.due : null, isNew, isDue: !isNew && s.due <= now };
	});
}

/** How many cards there are, ignoring search and filters. */
export async function countCards(): Promise<number> {
	const { cards } = await getRepos();
	return (await cards.list()).length;
}

export async function listTags(): Promise<string[]> {
	const { cards } = await getRepos();
	return cards.tags();
}

/** How many cards today's review queue holds. */
export async function dueCount(now = Date.now()): Promise<number> {
	return (await todayQueue(await openMainDb(), now)).length;
}

/** "Today", "Tomorrow", "In 3 days", "In 2 mo", or "New" for cards never reviewed. */
export function formatDue(row: Pick<CardRowData, 'due' | 'isNew'>, now = Date.now()): string {
	if (row.isNew || row.due === null) return 'New';
	const days = Math.round((startOfLocalDay(row.due) - startOfLocalDay(now)) / 86_400_000);
	if (days <= 0) return 'Today';
	if (days === 1) return 'Tomorrow';
	if (days < 30) return `In ${days} days`;
	if (days < 365) return `In ${Math.round(days / 30)} mo`;
	return `In ${Math.round((days / 365) * 10) / 10} yr`;
}

/** Split "a, b ,c" into trimmed, unique, non-empty tags. */
export function parseTags(text: string): string[] {
	return [
		...new Set(
			text
				.split(',')
				.map((t) => t.trim())
				.filter(Boolean)
		)
	];
}
