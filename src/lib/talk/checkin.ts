/** Check-in material: lapsed cards, saved topics and recent writing mistakes. */
import type { Repos } from '#lib/db/index.js';
import { readFeedback } from '#lib/writing/index.js';
import type { TopicMaterial } from './prompts.js';

const DAY = 86_400_000;
export const CHECKIN_DAYS = 14;
const MAX_WORDS = 10;
const MAX_TOPICS = 5;
const MAX_ATTEMPTS = 10;
const MAX_MISTAKES = 10;

export type CheckinMaterial = Extract<TopicMaterial, { kind: 'checkin' }>;

export async function loadCheckinMaterial(repos: Repos, now: number): Promise<CheckinMaterial> {
	// Cards rated Again or Hard in the last 14 days, worst first.
	const logs = await repos.reviewLogs.listBetween(now - CHECKIN_DAYS * DAY, now + 1);
	const score = new Map<string, number>();
	for (const l of logs) {
		if (l.rating <= 2) score.set(l.card_id, (score.get(l.card_id) ?? 0) + (l.rating === 1 ? 2 : 1));
	}
	const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_WORDS * 2);
	const cards = await Promise.all(ranked.map(([id]) => repos.cards.get(id)));
	const words = cards
		.filter((c) => c && !c.deleted_at)
		.slice(0, MAX_WORDS)
		.map((c) => ({ front: c!.front, back: c!.back }));

	const topics = (await repos.topics.list())
		.filter((t) => !t.deleted_at)
		.sort((a, b) => b.created_at - a.created_at)
		.slice(0, MAX_TOPICS)
		.map((t) => (t.summary ? `${t.name} (${t.summary})` : t.name));

	const mistakes: { wrong: string; right: string }[] = [];
	for (const a of await repos.writingAttempts.list(MAX_ATTEMPTS)) {
		for (const m of readFeedback(a.feedback)?.mistakes ?? []) {
			if (mistakes.length < MAX_MISTAKES) mistakes.push({ wrong: m.wrong, right: m.right });
		}
	}
	return { kind: 'checkin', words, topics, mistakes };
}
