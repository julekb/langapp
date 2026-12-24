import type { SqlRunner } from '../db/db';
import { toCsv } from './csv';
import { IMPORT_FIELDS } from './import';

/** Live cards as CSV (header row, UTF-8, tags joined with "; "). Re-importable. */
export async function cardsToCsv(db: SqlRunner): Promise<string> {
	const rows = await db.all<Record<string, string>>(
		`SELECT front, back, part_of_speech, pronunciation, example, source, tags
		 FROM cards WHERE deleted_at IS NULL ORDER BY created_at, id`
	);
	const body = rows.map((r) =>
		IMPORT_FIELDS.map((f) => (f === 'tags' ? (JSON.parse(r.tags) as string[]).join('; ') : r[f]))
	);
	return toCsv([[...IMPORT_FIELDS], ...body]);
}
