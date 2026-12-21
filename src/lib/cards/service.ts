/** Card operations for the Cards tab: they combine the card and scheduling repositories. */
import { getRepos, openMainDb, type Card, type CardInput, type CardState } from '#lib/db/index.js';
import { readSettings } from '#lib/settings/index.js';
import { buildQueue, endOfLocalDay, startOfLocalDay, type SrsCardState } from '#lib/srs/index.js';
import { addCards } from './add';

export interface CardRowData {
	card: Card;
	/** Epoch ms when the card is next due, or null when it has no state. */
	due: number | null;
	isNew: boolean;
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

export async function listCardRows(search: string, tag: string): Promise<CardRowData[]> {
	const { cards, cardState } = await getRepos();
	const [list, states] = await Promise.all([
		cards.list({ search: search || undefined, tag: tag || undefined }),
		cardState.listAll()
	]);
	const byId = new Map(states.map((s) => [s.card_id, s]));
	return list.map((card) => {
		const s = byId.get(card.id);
		return { card, due: s ? s.due : null, isNew: !s || s.state === 0 };
	});
}

export async function listTags(): Promise<string[]> {
	const { cards } = await getRepos();
	return cards.tags();
}

function toSrs(s: CardState): SrsCardState {
	return {
		due: s.due,
		stability: s.stability,
		difficulty: s.difficulty,
		elapsed_days: s.elapsed_days,
		scheduled_days: s.scheduled_days,
		learning_steps: s.learning_steps,
		reps: s.reps,
		lapses: s.lapses,
		state: s.state as SrsCardState['state'],
		last_review: s.last_review
	};
}

/** Cards in today's review queue (due learning and review cards plus new cards up to the daily limit). */
export async function dueCount(now = Date.now()): Promise<number> {
	const repos = await getRepos();
	const [states, logs, { newPerDay }] = await Promise.all([
		repos.cardState.listAll(),
		repos.reviewLogs.listBetween(startOfLocalDay(now), endOfLocalDay(now)),
		readSettings(repos)
	]);
	const queue = buildQueue(
		states.map((s) => ({ id: s.card_id, state: toSrs(s) })),
		now,
		logs.map((l) => ({
			cardId: l.card_id,
			state: l.state as SrsCardState['state'],
			reviewedAt: l.reviewed_at
		})),
		{ newPerDay }
	);
	return queue.all.length;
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
