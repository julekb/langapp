/** Splits a card's example so the word it teaches can be shown in bold. */

export interface TextPart {
	text: string;
	bold: boolean;
}

/** A leading article is not part of the word: "la cuenta" also marks "tu cuenta". */
const ARTICLE = /^(el|la|los|las|un|una|unos|unas)\s+/i;
const EDGE_PUNCTUATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Bold every whole-word occurrence of `front` (without its article) in `example`, ignoring case
 * but not accents. When it is not found, the whole example is one plain part.
 */
export function highlightWord(example: string, front: string): TextPart[] {
	const text = example.normalize('NFC');
	const word = front
		.normalize('NFC')
		.trim()
		.replace(ARTICLE, '')
		.replace(EDGE_PUNCTUATION, '')
		.split(/\s+/)
		.map(escape)
		.join('\\s+');
	if (!word) return [{ text, bold: false }];

	const found = new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'giu');
	const parts: TextPart[] = [];
	let end = 0;
	for (const match of text.matchAll(found)) {
		if (match.index > end) parts.push({ text: text.slice(end, match.index), bold: false });
		parts.push({ text: match[0], bold: true });
		end = match.index + match[0].length;
	}
	if (end < text.length) parts.push({ text: text.slice(end), bold: false });
	return parts;
}
