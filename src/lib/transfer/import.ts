import type { SqlRunner } from '../db/db';
import { createRepos } from '../db/repos';
import type { CardInput } from '../db/types';
import { createInitialState } from '../srs';

/** Card fields a column can be mapped to. */
export const IMPORT_FIELDS = [
	'front',
	'back',
	'part_of_speech',
	'pronunciation',
	'example',
	'source',
	'tags'
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const FIELD_LABELS: Record<ImportField, string> = {
	front: 'Front (Spanish)',
	back: 'Back (meaning)',
	part_of_speech: 'Part of speech',
	pronunciation: 'Pronunciation',
	example: 'Example',
	source: 'Source',
	tags: 'Tags'
};

/** One entry per column: the field it fills, or null to ignore the column. */
export type ColumnMapping = (ImportField | null)[];

const HEADER_ALIASES: Record<ImportField, string[]> = {
	front: ['front', 'word', 'spanish', 'term', 'palabra', 'es'],
	back: ['back', 'meaning', 'translation', 'english', 'definition', 'significado', 'en'],
	part_of_speech: ['part_of_speech', 'part of speech', 'pos', 'type'],
	pronunciation: ['pronunciation', 'ipa'],
	example: ['example', 'sentence', 'ejemplo'],
	source: ['source', 'class', 'origin'],
	tags: ['tags', 'tag', 'labels']
};

function fieldForHeader(name: string): ImportField | null {
	const n = name.trim().toLowerCase();
	for (const f of IMPORT_FIELDS) if (HEADER_ALIASES[f].includes(n)) return f;
	return null;
}

/** True when the first row looks like column names (it names front or back). */
export function looksLikeHeader(rows: string[][]): boolean {
	if (!rows.length) return false;
	const fields = rows[0].map(fieldForHeader);
	return fields.includes('front') || fields.includes('back');
}

/**
 * Suggest a mapping. With a header, columns are matched by name; otherwise
 * (or for unnamed columns) by position: front, back, part of speech, ...
 */
export function guessMapping(rows: string[][], hasHeader: boolean): ColumnMapping {
	const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
	if (hasHeader && rows.length) {
		const used = new Set<ImportField>();
		return Array.from({ length: width }, (_, i) => {
			const f = fieldForHeader(rows[0][i] ?? '');
			if (f && !used.has(f)) {
				used.add(f);
				return f;
			}
			return null;
		});
	}
	return Array.from({ length: width }, (_, i) => IMPORT_FIELDS[i] ?? null);
}

export interface SkippedRow {
	/** 1-based line number among the parsed rows, counting the header. */
	row: number;
	reason: 'missing front' | 'missing back';
}

export interface ImportPreview {
	/** Cards that would be created. */
	cards: CardInput[];
	/** Rows without a front or a back. */
	invalid: SkippedRow[];
	/** Rows whose front already exists (in the app or earlier in the file). */
	duplicates: number;
	/** Data rows read, excluding the header and blank rows. */
	totalRows: number;
}

export function splitTags(value: string): string[] {
	return value
		.split(/[;|]/)
		.map((t) => t.trim())
		.filter(Boolean);
}

/** Case and accent sensitive, ignoring surrounding spaces. */
export function dedupeKey(front: string): string {
	return front.trim();
}

export interface PreviewOptions {
	hasHeader: boolean;
	mapping: ColumnMapping;
	/** Fronts of cards that already exist. */
	existingFronts: Iterable<string>;
	/** Added to every imported card, e.g. a class date. */
	tag?: string;
}

export function buildPreview(rows: string[][], opts: PreviewOptions): ImportPreview {
	const seen = new Set<string>();
	for (const f of opts.existingFronts) seen.add(dedupeKey(f));
	const tag = opts.tag?.trim();
	const result: ImportPreview = { cards: [], invalid: [], duplicates: 0, totalRows: 0 };
	const offset = opts.hasHeader ? 1 : 0;

	rows.slice(offset).forEach((cells, i) => {
		const row = i + offset + 1;
		const values: Partial<Record<ImportField, string>> = {};
		opts.mapping.forEach((field, col) => {
			if (field && values[field] === undefined) values[field] = (cells[col] ?? '').trim();
		});
		if (Object.values(values).every((v) => !v)) return; // blank in every mapped column
		result.totalRows++;
		const front = values.front ?? '';
		const back = values.back ?? '';
		if (!front) return void result.invalid.push({ row, reason: 'missing front' });
		if (!back) return void result.invalid.push({ row, reason: 'missing back' });
		const key = dedupeKey(front);
		if (seen.has(key)) {
			result.duplicates++;
			return;
		}
		seen.add(key);
		const tags = splitTags(values.tags ?? '');
		if (tag && !tags.includes(tag)) tags.push(tag);
		result.cards.push({
			front,
			back,
			part_of_speech: values.part_of_speech ?? '',
			pronunciation: values.pronunciation ?? '',
			example: values.example ?? '',
			source: values.source ?? '',
			tags
		});
	});
	return result;
}

/** Fronts of all live cards, for duplicate checks. */
export async function existingFronts(db: SqlRunner): Promise<string[]> {
	const rows = await db.all<{ front: string }>('SELECT front FROM cards WHERE deleted_at IS NULL');
	return rows.map((r) => r.front);
}

/**
 * Create the cards and their initial scheduling state in one transaction.
 * Returns how many were created.
 */
export async function saveImport(
	db: SqlRunner,
	cards: CardInput[],
	now: () => number = Date.now
): Promise<number> {
	return db.transaction(async (tx) => {
		const repos = createRepos(tx, { now });
		for (const input of cards) {
			const card = await repos.cards.create(input);
			await repos.cardState.save({ card_id: card.id, ...createInitialState(now()) });
		}
		return cards.length;
	});
}
