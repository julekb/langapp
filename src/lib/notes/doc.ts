/** The note `source` for an import: the Google Doc link it was fetched from, or 'paste'. */
export function noteSourceFor(docLink: string | null | undefined): string {
	const link = docLink?.trim();
	return link ? link : 'paste';
}

/** Puts fetched Doc text into the notes box, keeping anything already typed or pasted. */
export function joinNotesText(current: string, fetched: string): string {
	const before = current.trimEnd();
	const after = fetched.trim();
	if (!before) return after;
	if (!after) return before;
	return `${before}\n\n${after}`;
}
