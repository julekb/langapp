/** Writing operations for the Write tab: they combine settings, cards, topics, attempts and AI. */
import { getAiProvider } from '#lib/ai/index.js';
import { getRepos, type Topic, type WritingAttempt } from '#lib/db/index.js';
import { readSettings } from '#lib/settings/index.js';
import {
	buildCorrectionPrompt,
	buildExercisePrompt,
	parseCorrection,
	parseExercise,
	type Correction,
	type Exercise,
	type ExerciseKind
} from './prompts.js';

const MAX_DUE_WORDS = 8;

export async function listTopics(): Promise<Topic[]> {
	const { topics } = await getRepos();
	return topics.list();
}

export async function listRecentAttempts(limit = 10): Promise<WritingAttempt[]> {
	const { writingAttempts } = await getRepos();
	return writingAttempts.list(limit);
}

/** Soft deletes an attempt. Returns false when it was already gone. */
export async function deleteAttempt(id: string): Promise<boolean> {
	const { writingAttempts } = await getRepos();
	return writingAttempts.softDelete(id);
}

/** Fronts of cards due now (oldest first), for the exercise to reuse. */
async function dueWords(now: number): Promise<string[]> {
	const { cards, cardState } = await getRepos();
	const due = (await cardState.listDue(now, 'front')).slice(0, MAX_DUE_WORDS);
	const found = await Promise.all(due.map((s) => cards.get(s.card_id)));
	return found.filter((c) => c && !c.deleted_at).map((c) => c!.front);
}

export async function generateExercise(
	kind: ExerciseKind,
	topic: Topic | null,
	now = Date.now()
): Promise<Exercise> {
	const repos = await getRepos();
	const [settings, words, ai] = await Promise.all([
		readSettings(repos),
		dueWords(now),
		getAiProvider(repos)
	]);
	const topicText = topic ? [topic.summary ? `${topic.name} (${topic.summary})` : topic.name] : [];
	const req = buildExercisePrompt({
		kind,
		level: settings.level,
		topics: topicText,
		dueWords: words,
		nativeLanguage: settings.nativeLanguage
	});
	const raw = await ai.complete<unknown>({ task: 'writingExercise', ...req });
	return parseExercise(raw);
}

/** Corrects the answer and saves the attempt (feedback = the correction). */
export async function checkAnswer(
	kind: ExerciseKind,
	prompt: string,
	answer: string
): Promise<{ correction: Correction; attempt: WritingAttempt }> {
	const repos = await getRepos();
	const [settings, ai] = await Promise.all([readSettings(repos), getAiProvider(repos)]);
	const req = buildCorrectionPrompt({
		kind,
		prompt,
		answer,
		nativeLanguage: settings.nativeLanguage
	});
	const raw = await ai.complete<unknown>({ task: 'writingCorrection', ...req });
	const correction = parseCorrection(raw);
	const attempt = await repos.writingAttempts.create({
		kind,
		prompt,
		answer,
		feedback: correction
	});
	return { correction, attempt };
}
