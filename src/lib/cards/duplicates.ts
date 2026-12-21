/** The one rule for "this word is already a card". Pure, no I/O. */

/** Ignores case and extra spaces, keeps accents (`si` and `sí` differ). */
export function cardKey(front: string): string {
	return front.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** For previews: flags items that are already cards, or repeat an earlier item of the list. */
export function markDuplicates<T extends { front: string }>(
	items: T[],
	existingFronts: Iterable<string>
): (T & { duplicate: boolean })[] {
	const seen = new Set<string>();
	for (const front of existingFronts) seen.add(cardKey(front));
	return items.map((item) => {
		const key = cardKey(item.front);
		const duplicate = seen.has(key);
		seen.add(key);
		return { ...item, duplicate };
	});
}
