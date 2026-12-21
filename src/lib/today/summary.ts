/** Today screen numbers and lines. Pure functions, no database or UI code. */
import type { Correction } from '#lib/writing/prompts.js';

/** Rough time per card, used only for the "About N min" estimate on Today. */
export const SECONDS_PER_CARD = 20;

export interface TodaySummary {
	/** Cards in today's queue. */
	count: number;
	/** Estimated minutes to finish the queue (at least 1 when there are cards). */
	minutes: number;
	/** True when there is nothing left to review today. */
	done: boolean;
}

export function summarizeQueue(count: number): TodaySummary {
	const safe = Math.max(0, Math.floor(count));
	return {
		count: safe,
		minutes: safe === 0 ? 0 : Math.max(1, Math.ceil((safe * SECONDS_PER_CARD) / 60)),
		done: safe === 0
	};
}

const LANGUAGE_NAMES: Record<string, string> = {
	'es-ES': 'Spanish'
};

/** "Spanish · A1" style label for the header. */
export function languageLabel(language: string, level: string): string {
	return `${LANGUAGE_NAMES[language] ?? language} · ${level}`;
}

/** Secondary line for the Writing row, from the newest attempt's correction (null when none). */
export function writingSub(last: Correction | null): string {
	if (last?.ok) return 'Last time: correct';
	const n = last?.mistakes.length ?? 0;
	if (n === 0) return 'Short exercise with corrections';
	return `Last time: ${n} ${n === 1 ? 'mistake' : 'mistakes'}`;
}

/** Secondary line for the Conversation row; `open` is the conversation to continue, if any. */
export function conversationSub(open: { title: string } | null): string {
	if (!open) return 'Practice speaking';
	const title = open.title.trim();
	return title ? `Continue “${title}”` : 'Continue your conversation';
}
