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
	CardStateKind,
	Rating,
	RATINGS,
	type IntervalPreview,
	type ReviewResult,
	type SchedulerOptions,
	type SrsCardState
} from './types';

const DEFAULT_RETENTION = 0.9;
/** One step, so Good is enough to finish a new or forgotten card until its next date. */
const STEPS = ['10m'] as const;
const DAY_MS = 86_400_000;
const cache = new Map<number, FSRS>();

function getFsrs(retention: number): FSRS {
	let f = cache.get(retention);
	if (!f) {
		f = fsrs(
			generatorParameters({
				request_retention: retention,
				learning_steps: STEPS,
				relearning_steps: STEPS
			})
		);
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

const isLearning = (state: CardStateKind) =>
	state === CardStateKind.Learning || state === CardStateKind.Relearning;

/**
 * Apply a rating at `now`. Returns the new state and a log row. Does not mutate `state`.
 *
 * Again brings a card back in 10 minutes, as often as needed. Hard brings a card being learned back
 * once; the next Hard sends it to tomorrow. Good and Easy finish it until its next date.
 * `learning_steps` is 1 while a card waits for its second look after Hard, else 0.
 */
export function reviewCard(
	state: SrsCardState,
	rating: Rating,
	now: number,
	options: SchedulerOptions = {}
): ReviewResult {
	const f = getFsrs(options.retention ?? DEFAULT_RETENTION);
	// FSRS has a single step here, so it always starts from step 0.
	const card = toFsrsCard({ ...state, learning_steps: 0 });
	const item = f.next(card, new Date(now), rating as number as Grade);
	const next = fromFsrsCard(item.card);
	if (rating === Rating.Hard && isLearning(next.state)) {
		if (isLearning(state.state) && state.learning_steps > 0) {
			next.state = CardStateKind.Review;
			next.scheduled_days = 1;
			next.due = now + DAY_MS;
		} else {
			next.learning_steps = 1;
		}
	}
	return {
		state: next,
		log: { ...fromFsrsLog(item.log), learning_steps: state.learning_steps }
	};
}

/** Next due time and button label for all four ratings, in order Again, Hard, Good, Easy. */
export function previewIntervals(
	state: SrsCardState,
	now: number,
	options: SchedulerOptions = {}
): IntervalPreview[] {
	return RATINGS.map((rating) => {
		const { due } = reviewCard(state, rating, now, options).state;
		return { rating, due, label: formatInterval(due, now) };
	});
}
