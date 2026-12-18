/**
 * Compare what the user said with the expected word or phrase.
 * Case and punctuation are ignored; accents are kept (está is not esta).
 * No score: each expected word is just marked as heard or not.
 */

export interface WordMatch {
	word: string;
	ok: boolean;
}

export interface CompareResult {
	/** Expected words, each marked as heard or missed. */
	expected: WordMatch[];
	/** Words that were heard but are not in the expected text. */
	extra: string[];
	/** True when every expected word was heard and nothing extra. */
	exact: boolean;
}

/** Lower-case, trim and split into words, dropping punctuation but keeping accents and ñ. */
export function tokenize(text: string, locale = 'es-ES'): string[] {
	return text
		.normalize('NFC')
		.toLocaleLowerCase(locale)
		.split(/[^\p{L}\p{N}']+/u)
		.map((w) => w.replace(/^'+|'+$/g, ''))
		.filter(Boolean);
}

export function compareSpeech(expected: string, heard: string, locale = 'es-ES'): CompareResult {
	const want = tokenize(expected, locale);
	const got = tokenize(heard, locale);
	const pool = new Map<string, number>();
	for (const w of got) pool.set(w, (pool.get(w) ?? 0) + 1);

	const marked = want.map((word) => {
		const n = pool.get(word) ?? 0;
		if (n > 0) pool.set(word, n - 1);
		return { word, ok: n > 0 };
	});
	const extra: string[] = [];
	for (const w of got) {
		const n = pool.get(w) ?? 0;
		if (n > 0) {
			extra.push(w);
			pool.set(w, n - 1);
		}
	}
	return {
		expected: marked,
		extra,
		exact: marked.every((m) => m.ok) && extra.length === 0
	};
}
