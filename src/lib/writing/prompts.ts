/** Writing exercises: pure prompt builders and parsers. No database, UI or SDK code. */
import { validateJson, type AiMessage, type JsonSchema } from '#lib/ai/index.js';

export const EXERCISE_KINDS = ['free', 'gap', 'transform', 'fix'] as const;
export type ExerciseKind = (typeof EXERCISE_KINDS)[number];

export const KIND_LABELS: Record<ExerciseKind, string> = {
	free: 'Free writing',
	gap: 'Fill the gap',
	transform: 'Transform',
	fix: 'Fix the error'
};

export const isExerciseKind = (v: unknown): v is ExerciseKind =>
	(EXERCISE_KINDS as readonly unknown[]).includes(v);

const LANGUAGE_NAMES: Record<string, string> = {
	en: 'English',
	pl: 'Polish',
	de: 'German',
	fr: 'French'
};
const nativeName = (code: string) => LANGUAGE_NAMES[code] ?? code;

const KIND_INSTRUCTIONS: Record<ExerciseKind, string> = {
	free: 'a free writing task: a short situation or question the learner answers in 2-4 sentences.',
	gap: 'a single Spanish sentence or short text with one or more gaps marked ___ for the learner to fill in.',
	transform:
		'a Spanish sentence the learner must rewrite in another tense, person or form. Name the target form in the instruction.',
	fix: 'a short Spanish text containing one or two deliberate errors. The learner must find and correct them. Do not reveal the errors.'
};

export interface Exercise {
	prompt: string;
}

export interface Mistake {
	wrong: string;
	right: string;
	explanation: string;
}

export interface Correction {
	corrected: string;
	ok: boolean;
	mistakes: Mistake[];
	tip: string;
}

export const EXERCISE_SCHEMA: JsonSchema = {
	type: 'object',
	properties: { prompt: { type: 'string' } },
	required: ['prompt'],
	additionalProperties: false
};

export const CORRECTION_SCHEMA: JsonSchema = {
	type: 'object',
	properties: {
		corrected: { type: 'string' },
		ok: { type: 'boolean' },
		mistakes: {
			type: 'array',
			items: {
				type: 'object',
				properties: {
					wrong: { type: 'string' },
					right: { type: 'string' },
					explanation: { type: 'string' }
				},
				required: ['wrong', 'right', 'explanation'],
				additionalProperties: false
			}
		},
		tip: { type: 'string' }
	},
	required: ['corrected', 'ok', 'mistakes', 'tip'],
	additionalProperties: false
};

export interface AiRequest {
	system: string;
	messages: AiMessage[];
	schema: JsonSchema;
}

export interface ExerciseInput {
	kind: ExerciseKind;
	level: string;
	topics: string[];
	dueWords: string[];
	nativeLanguage: string;
}

export function buildExercisePrompt(input: ExerciseInput): AiRequest {
	const native = nativeName(input.nativeLanguage);
	const system = [
		`You are a Spanish teacher writing one exercise for a learner at CEFR level ${input.level}.`,
		`Write the exercise as ${KIND_INSTRUCTIONS[input.kind]}`,
		`Write the instruction to the learner in ${native}; the Spanish text itself stays in Spanish.`,
		'Keep vocabulary and grammar suitable for the level. Return only the exercise text in "prompt".'
	].join('\n');
	const lines = [`Exercise type: ${KIND_LABELS[input.kind]}.`];
	if (input.topics.length) lines.push(`Grammar topics to practise: ${input.topics.join('; ')}.`);
	if (input.dueWords.length) {
		lines.push(`Try to use these words the learner is reviewing: ${input.dueWords.join(', ')}.`);
	}
	return {
		system,
		messages: [{ role: 'user', content: lines.join('\n') }],
		schema: EXERCISE_SCHEMA
	};
}

export interface CorrectionInput {
	kind: ExerciseKind;
	prompt: string;
	answer: string;
	nativeLanguage: string;
}

export function buildCorrectionPrompt(input: CorrectionInput): AiRequest {
	const native = nativeName(input.nativeLanguage);
	const system = [
		"You are a kind, precise Spanish teacher correcting a learner's answer to a writing exercise.",
		`Write every explanation and the tip in ${native}. Keep Spanish text in Spanish.`,
		'"corrected" is the full corrected answer. "ok" is true only when the answer needs no corrections.',
		'List each mistake with the wrong part, the right version and a short explanation. Use an empty list when there are none.',
		'"tip" is one short, useful tip for next time.'
	].join('\n');
	const content = [
		`Exercise type: ${KIND_LABELS[input.kind]}.`,
		`Exercise:\n${input.prompt}`,
		`Learner's answer:\n${input.answer}`
	].join('\n\n');
	return { system, messages: [{ role: 'user', content }], schema: CORRECTION_SCHEMA };
}

/** Validates an exercise reply. Throws `AiError('bad-output')`. */
export function parseExercise(value: unknown): Exercise {
	const out = validateJson<Exercise>(value, EXERCISE_SCHEMA);
	return { prompt: out.prompt.trim() };
}

/** Validates a correction reply. Throws `AiError('bad-output')`. */
export function parseCorrection(value: unknown): Correction {
	const out = validateJson<Correction>(value, CORRECTION_SCHEMA);
	return {
		corrected: out.corrected,
		ok: out.ok,
		mistakes: out.mistakes.map((m) => ({
			wrong: m.wrong,
			right: m.right,
			explanation: m.explanation
		})),
		tip: out.tip
	};
}

/** Reads a stored attempt's feedback; null when it is missing or not a correction. */
export function readFeedback(value: unknown): Correction | null {
	try {
		return parseCorrection(value);
	} catch {
		return null;
	}
}
