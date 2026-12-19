/** Notes import: prompt building and duplicate detection (pure, no I/O). */
import type { JsonSchema } from '#lib/ai/index.js';

export interface ImportedWord {
	front: string;
	back: string;
	part_of_speech: string;
	example: string;
}

export interface ImportedTopic {
	name: string;
	summary: string;
	examples: string[];
}

export interface NotesImportResult {
	title: string;
	words: ImportedWord[];
	topics: ImportedTopic[];
}

const str = { type: 'string' };

export const NOTES_IMPORT_SCHEMA: JsonSchema = {
	type: 'object',
	properties: {
		title: str,
		words: {
			type: 'array',
			items: {
				type: 'object',
				properties: { front: str, back: str, part_of_speech: str, example: str },
				required: ['front', 'back', 'part_of_speech', 'example'],
				additionalProperties: false
			}
		},
		topics: {
			type: 'array',
			items: {
				type: 'object',
				properties: { name: str, summary: str, examples: { type: 'array', items: str } },
				required: ['name', 'summary', 'examples'],
				additionalProperties: false
			}
		}
	},
	required: ['title', 'words', 'topics'],
	additionalProperties: false
};

const LANGUAGE_NAMES: Record<string, string> = {
	'es-ES': 'Spanish (Spain)',
	en: 'English',
	pl: 'Polish',
	de: 'German',
	fr: 'French'
};

const languageName = (code: string) => LANGUAGE_NAMES[code] ?? code;

/** System prompt asking for JSON that matches `NOTES_IMPORT_SCHEMA`. */
export function buildNotesImportSystem(opts: {
	nativeLanguage: string;
	targetLanguage?: string;
	level?: string;
}): string {
	const native = languageName(opts.nativeLanguage);
	const target = languageName(opts.targetLanguage ?? 'es-ES');
	return [
		`You help a language learner turn their class notes into study material.`,
		`The learner's native language is ${native} (${opts.nativeLanguage}). The language being learned is ${target} (${opts.targetLanguage ?? 'es-ES'}).${opts.level ? ` Their level is ${opts.level}.` : ''}`,
		`Read the notes and return only JSON of this shape:`,
		`{ "title": string, "words": [{ "front": string, "back": string, "part_of_speech": string, "example": string }], "topics": [{ "name": string, "summary": string, "examples": string[] }] }`,
		`- title: a short title for the class or notes.`,
		`- words: vocabulary worth memorising. front is the ${target} word or phrase (with the article for nouns), back is its meaning in ${native}, part_of_speech is a short label (noun, verb, adjective, phrase...), example is one short ${target} sentence using it. Skip duplicates and trivial words.`,
		`- topics: grammar points or themes covered. name is short, summary is 1-3 sentences explained in ${native}, examples are ${target} sentences.`,
		`Use empty strings or empty arrays when something is not in the notes. Do not invent content that the notes do not support.`
	].join('\n');
}

export function buildNotesImportMessage(text: string): string {
	return `Class notes:\n\n${text.trim()}`;
}

const norm = (s: string) => s.trim().toLowerCase();

export interface DedupedWord extends ImportedWord {
	duplicate: boolean;
}

/** Flags words whose front (trimmed, case-insensitive) is already a card. */
export function dedupe(words: ImportedWord[], existingCards: { front: string }[]): DedupedWord[] {
	const seen = new Set(existingCards.map((c) => norm(c.front)));
	return words.map((w) => ({ ...w, duplicate: seen.has(norm(w.front)) }));
}

/** "2026-12-16" (from an `<input type="date">`) to local midnight epoch ms, or null. */
export function parseClassDate(value: string): number | null {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
	if (!m) return null;
	const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
	return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function formatClassDate(ms: number): string {
	const d = new Date(ms);
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
