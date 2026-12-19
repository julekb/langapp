/** Today screen numbers. Pure functions, no database or UI code. */

/** Rough time per card, used only for the "about N min" estimate on Today. */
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

/** "Friday 18 December" style date in the device locale. */
export function formatToday(now: number, locale?: string): string {
	return new Intl.DateTimeFormat(locale, {
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	}).format(new Date(now));
}

const LANGUAGE_NAMES: Record<string, string> = {
	'es-ES': 'Spanish'
};

/** "Spanish · A1" style label for the header. */
export function languageLabel(language: string, level: string): string {
	return `${LANGUAGE_NAMES[language] ?? language} · ${level}`;
}

/** Secondary line for the Conversation row: "Practice speaking" or a count of past conversations. */
export function conversationSub(count: number): string {
	const safe = Math.max(0, Math.floor(count));
	if (safe === 0) return 'Practice speaking';
	return `${safe} ${safe === 1 ? 'conversation' : 'conversations'}`;
}
