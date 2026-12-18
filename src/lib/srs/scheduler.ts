import {
	createEmptyCard,
	fsrs,
	generatorParameters,
	type Card,
	type FSRS,
	type Grade,
	type ReviewLog
} from 'ts-fsrs';
import { formatInterval } from './format';
import {
	RATINGS,
	type CardStateKind,
	type IntervalPreview,
	type Rating,
	type ReviewResult,
	type SchedulerOptions,
	type SrsCardState
} from './types';

const DEFAULT_RETENTION = 0.9;
const cache = new Map<number, FSRS>();

function getFsrs(retention: number): FSRS {
	let f = cache.get(retention);
	if (!f) {
		f = fsrs(generatorParameters({ request_retention: retention }));
		cache.set(retention, f);
	}
	return f;
}

function toFsrsCard(s: SrsCardState): Card {
	return {
		due: new Date(s.due),
		stability: s.stability,
		difficulty: s.difficulty,
		elapsed_days: s.elapsed_days,
		scheduled_days: s.scheduled_days,
		learning_steps: s.learning_steps,
		reps: s.reps,
		lapses: s.lapses,
		state: s.state,
		last_review: s.last_review === null ? undefined : new Date(s.last_review)
	};
}

function fromFsrsCard(c: Card): SrsCardState {
	return {
		due: c.due.getTime(),
		stability: c.stability,
		difficulty: c.difficulty,
		elapsed_days: c.elapsed_days,
		scheduled_days: c.scheduled_days,
		learning_steps: c.learning_steps,
		reps: c.reps,
		lapses: c.lapses,
		state: c.state as number as CardStateKind,
		last_review: c.last_review ? c.last_review.getTime() : null
	};
}

function fromFsrsLog(l: ReviewLog): ReviewResult['log'] {
	return {
		rating: l.rating as number as Rating,
		state: l.state as number as CardStateKind,
		due: l.due.getTime(),
		stability: l.stability,
		difficulty: l.difficulty,
		elapsed_days: l.elapsed_days,
		last_elapsed_days: l.last_elapsed_days,
		scheduled_days: l.scheduled_days,
		learning_steps: l.learning_steps,
		reviewed_at: l.review.getTime()
	};
}

/** State for a brand new card. It is due immediately. */
export function createInitialState(now: number): SrsCardState {
	return fromFsrsCard(createEmptyCard(new Date(now)));
}

/** Apply a rating at `now`. Returns the new state and a log row. Does not mutate `state`. */
export function reviewCard(
	state: SrsCardState,
	rating: Rating,
	now: number,
	options: SchedulerOptions = {}
): ReviewResult {
	const f = getFsrs(options.retention ?? DEFAULT_RETENTION);
	const item = f.next(toFsrsCard(state), new Date(now), rating as number as Grade);
	return { state: fromFsrsCard(item.card), log: fromFsrsLog(item.log) };
}

/** Next due time and button label for all four ratings, in order Again, Hard, Good, Easy. */
export function previewIntervals(
	state: SrsCardState,
	now: number,
	options: SchedulerOptions = {}
): IntervalPreview[] {
	const f = getFsrs(options.retention ?? DEFAULT_RETENTION);
	const record = f.repeat(toFsrsCard(state), new Date(now));
	return RATINGS.map((rating) => {
		const due = record[rating as number as Grade].card.due.getTime();
		return { rating, due, label: formatInterval(due, now) };
	});
}
