/** Browser-only helpers to save a file from the page. */

export function downloadBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadBytes(bytes: Uint8Array, filename: string, type: string): void {
	downloadBlob(new Blob([bytes as BlobPart], { type }), filename);
}

/** UTF-8 with a byte order mark so Excel shows accents and ñ correctly. */
export function downloadText(text: string, filename: string, type: string): void {
	downloadBlob(new Blob(['\ufeff', text], { type: `${type};charset=utf-8` }), filename);
}

export function backupFileName(ext: string, date = new Date()): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `langapp-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.${ext}`;
}
