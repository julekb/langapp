/** Small CSV/TSV reader and writer (RFC 4180 quoting, UTF-8). */

export type Delimiter = ',' | ';' | '\t';

/** Pick the delimiter that appears most in the first line outside quotes. Defaults to a comma. */
export function detectDelimiter(text: string): Delimiter {
	const candidates: Delimiter[] = ['\t', ',', ';'];
	const counts = new Map<Delimiter, number>(candidates.map((d) => [d, 0]));
	let inQuotes = false;
	for (const ch of stripBom(text)) {
		if (ch === '"') inQuotes = !inQuotes;
		else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
		else if (!inQuotes && counts.has(ch as Delimiter)) {
			counts.set(ch as Delimiter, counts.get(ch as Delimiter)! + 1);
		}
	}
	let best: Delimiter = ',';
	let bestCount = 0;
	for (const d of candidates) {
		const n = counts.get(d)!;
		if (n > bestCount) {
			best = d;
			bestCount = n;
		}
	}
	return best;
}

function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Parse delimited text into rows of cells. Handles quoted fields with
 * delimiters, line breaks and doubled quotes. Blank lines are dropped.
 */
export function parseDelimited(
	text: string,
	delimiter: Delimiter = detectDelimiter(text)
): string[][] {
	const input = stripBom(text);
	const rows: string[][] = [];
	let row: string[] = [];
	let cell = '';
	let inQuotes = false;
	let sawContent = false;

	const endCell = () => {
		row.push(cell);
		cell = '';
	};
	const endRow = () => {
		endCell();
		if (sawContent) rows.push(row);
		row = [];
		sawContent = false;
	};

	for (let i = 0; i < input.length; i++) {
		const ch = input[i];
		if (inQuotes) {
			if (ch === '"') {
				if (input[i + 1] === '"') {
					cell += '"';
					i++;
				} else inQuotes = false;
			} else cell += ch;
		} else if (ch === '"' && cell === '') {
			inQuotes = true;
			sawContent = true;
		} else if (ch === delimiter) {
			sawContent = true;
			endCell();
		} else if (ch === '\n' || ch === '\r') {
			if (ch === '\r' && input[i + 1] === '\n') i++;
			endRow();
		} else {
			cell += ch;
			if (ch.trim() !== '') sawContent = true;
		}
	}
	if (cell !== '' || row.length > 0 || sawContent) endRow();
	return rows;
}

/** Write rows as CSV with a header-free body; quotes only where needed. */
export function toCsv(rows: string[][], delimiter: Delimiter = ','): string {
	const quote = (v: string) =>
		v.includes(delimiter) || /["\r\n]/.test(v) || v !== v.trim() ? `"${v.replace(/"/g, '""')}"` : v;
	return rows.map((r) => r.map(quote).join(delimiter)).join('\r\n') + '\r\n';
}
