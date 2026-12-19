import { GoogleError } from './errors';

const API = 'https://www.googleapis.com/drive/v3';

/** Ids are letters, digits, `-` and `_`; real ones are 20+ characters. */
const ID = /^[\w-]{20,}$/;
const DOC_URL = /^https?:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]+)(?:[/?#]|$)/;

/** The Doc id from a docs.google.com link, or a bare id. Null when it is neither. */
export function parseDocId(input: string): string | null {
	const text = input.trim();
	const fromUrl = DOC_URL.exec(text)?.[1];
	if (fromUrl) return ID.test(fromUrl) ? fromUrl : null;
	return ID.test(text) ? text : null;
}

export interface DocsClientOptions {
	/** A token with the `drive.readonly` scope. */
	getToken: () => Promise<string>;
	fetch?: typeof fetch;
}

export function createDocsClient(options: DocsClientOptions) {
	const doFetch = options.fetch ?? ((...args) => globalThis.fetch(...args));

	/** The Doc's text. Throws GoogleError: no-access, not-found, auth-needed, offline, http. */
	async function fetchDocText(id: string): Promise<string> {
		const token = await options.getToken();
		const url = `${API}/files/${encodeURIComponent(id)}/export?mimeType=text/plain`;
		let res: Response;
		try {
			res = await doFetch(url, { headers: { Authorization: `Bearer ${token}` } });
		} catch (e) {
			throw new GoogleError('offline', e instanceof Error ? e.message : 'Network error');
		}
		if (res.ok) return res.text();
		if (res.status === 401) throw new GoogleError('auth-needed', 'Google rejected the token', 401);
		if (res.status === 403) {
			throw new GoogleError(
				'no-access',
				'No access to this Doc. Ask the owner to share it with your Google account.',
				403
			);
		}
		if (res.status === 404) {
			throw new GoogleError('not-found', 'Doc not found. Check the link.', 404);
		}
		throw new GoogleError('http', `Could not read the Doc (${res.status})`, res.status);
	}

	return { fetchDocText };
}

export type DocsClient = ReturnType<typeof createDocsClient>;
