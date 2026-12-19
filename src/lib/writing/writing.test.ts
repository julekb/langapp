import { describe, expect, it } from 'vitest';
import { AiError } from '#lib/ai/index.js';
import {
	buildCorrectionPrompt,
	buildExercisePrompt,
	parseCorrection,
	parseExercise,
	readFeedback,
	EXERCISE_KINDS
} from './prompts';

describe('buildExercisePrompt', () => {
	it('mentions level, topics, due words and native language', () => {
		const r = buildExercisePrompt({
			kind: 'gap',
			level: 'B1',
			topics: ['Pretérito indefinido'],
			dueWords: ['perro', 'casa'],
			nativeLanguage: 'pl'
		});
		expect(r.system).toContain('B1');
		expect(r.system).toContain('Polish');
		expect(r.system).toContain('___');
		expect(r.messages[0].content).toContain('Pretérito indefinido');
		expect(r.messages[0].content).toContain('perro, casa');
		expect(r.schema.required).toEqual(['prompt']);
	});

	it('omits empty topics and words', () => {
		const r = buildExercisePrompt({
			kind: 'free',
			level: 'A1',
			topics: [],
			dueWords: [],
			nativeLanguage: 'en'
		});
		expect(r.messages[0].content).not.toContain('topics');
		expect(r.messages[0].content).not.toContain('words');
	});

	it('has distinct instructions for every kind', () => {
		const systems = EXERCISE_KINDS.map(
			(kind) =>
				buildExercisePrompt({ kind, level: 'A2', topics: [], dueWords: [], nativeLanguage: 'en' })
					.system
		);
		expect(new Set(systems).size).toBe(EXERCISE_KINDS.length);
	});
});

describe('buildCorrectionPrompt', () => {
	it('includes the exercise, answer and native language', () => {
		const r = buildCorrectionPrompt({
			kind: 'fix',
			prompt: 'Yo soy cansado.',
			answer: 'Yo estoy cansado.',
			nativeLanguage: 'de'
		});
		expect(r.system).toContain('German');
		expect(r.messages[0].content).toContain('Yo soy cansado.');
		expect(r.messages[0].content).toContain('Yo estoy cansado.');
		expect(r.schema.required).toContain('mistakes');
	});
});

describe('parsers', () => {
	it('parses an exercise and trims it', () => {
		expect(parseExercise({ prompt: '  Escribe algo.  ' })).toEqual({ prompt: 'Escribe algo.' });
	});

	it('rejects a bad exercise', () => {
		expect(() => parseExercise({})).toThrow(AiError);
		expect(() => parseExercise({ prompt: 3 })).toThrow(AiError);
	});

	const good = {
		corrected: 'Estoy cansado.',
		ok: false,
		mistakes: [{ wrong: 'Soy', right: 'Estoy', explanation: 'Estado temporal' }],
		tip: 'Use estar for states.'
	};

	it('parses a correction', () => {
		expect(parseCorrection(good)).toEqual(good);
	});

	it('rejects bad corrections', () => {
		expect(() => parseCorrection({ ...good, ok: 'yes' })).toThrow(AiError);
		expect(() => parseCorrection({ ...good, mistakes: [{ wrong: 'a' }] })).toThrow(AiError);
		expect(() => parseCorrection(null)).toThrow(AiError);
	});

	it('readFeedback returns null for junk', () => {
		expect(readFeedback(good)).toEqual(good);
		expect(readFeedback(null)).toBeNull();
		expect(readFeedback({ nope: 1 })).toBeNull();
	});
});
