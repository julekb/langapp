const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Format the time from `now` to `due` for a grade button: "1 min", "10 min", "2 days", "3 mo". */
export function formatInterval(due: number, now: number): string {
	const ms = Math.max(0, due - now);
	if (ms < HOUR) {
		return `${Math.max(1, Math.round(ms / MIN))} min`;
	}
	if (ms < DAY) {
		return `${Math.round(ms / HOUR)} h`;
	}
	const days = Math.round(ms / DAY);
	if (days < 30) {
		return days === 1 ? '1 day' : `${days} days`;
	}
	if (days < 365) {
		return `${Math.round(days / 30)} mo`;
	}
	const years = Math.round((days / 365) * 10) / 10;
	return `${years} yr`;
}
