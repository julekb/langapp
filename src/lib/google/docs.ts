import { GoogleError } from './errors';

const API = 'https://docs.googleapis.com/v1/documents';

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

/** The parts of a Docs API document we read. */
interface StructuralElement {
	paragraph?: { elements?: { textRun?: { content?: string } }[] };
	table?: { tableRows?: { tableCells?: { content?: StructuralElement[] }[] }[] };
	tableOfContents?: { content?: StructuralElement[] };
}
interface Tab {
	documentTab?: { body?: { content?: StructuralElement[] } };
	childTabs?: Tab[];
}
export interface DocsDocument {
	body?: { content?: StructuralElement[] };
	tabs?: Tab[];
}

function elementsText(content: StructuralElement[] = []): string {
	let out = '';
	for (const el of content) {
		if (el.paragraph) {
			for (const e of el.paragraph.elements ?? []) out += e.textRun?.content ?? '';
		} else if (el.table) {
			for (const row of el.table.tableRows ?? []) {
				const cells = (row.tableCells ?? []).map((c) => elementsText(c.content).trim());
				out += cells.join('\t') + '\n';
			}
		}
		// Table of contents only repeats headings: skip it.
	}
	return out;
}

function tabsText(tabs: Tab[]): string[] {
	return tabs.flatMap((t) => [
		elementsText(t.documentTab?.body?.content),
		...tabsText(t.childTabs ?? [])
	]);
}

/** Plain text of a Docs API document: every tab, paragraphs and tables. */
export function documentText(doc: DocsDocument): string {
	const parts = doc.tabs?.length ? tabsText(doc.tabs) : [elementsText(doc.body?.content)];
	return parts
		.map((p) => p.trim())
		.filter(Boolean)
		.join('\n\n');
}

export interface DocsClientOptions {
	/** A token with the `documents.readonly` scope. */
	getToken: () => Promise<string>;
	/** Google rejected the token; `missing` when it lacks the scope, so the next try asks again. */
	onBadToken?: (missing: boolean) => void;
	fetch?: typeof fetch;
}

async function errorReason(res: Response): Promise<string> {
	try {
		const body = await res.json();
		const err = body?.error ?? {};
		const reasons = [
			err.status,
			...(err.errors ?? []).map((e: { reason?: string }) => e.reason),
			...(err.details ?? []).map((d: { reason?: string }) => d.reason)
		];
		return reasons.filter(Boolean).join(' ');
	} catch {
		return '';
	}
}

export function createDocsClient(options: DocsClientOptions) {
	const doFetch = options.fetch ?? ((...args) => globalThis.fetch(...args));

	/**
	 * The Doc's text, read with the Google Docs API.
	 * Throws GoogleError: no-access, not-found, auth-needed (also for a missing scope),
	 * api-disabled, offline, http.
	 */
	async function fetchDocText(id: string): Promise<string> {
		const token = await options.getToken();
		const url = `${API}/${encodeURIComponent(id)}?includeTabsContent=true`;
		let res: Response;
		try {
			res = await doFetch(url, { headers: { Authorization: `Bearer ${token}` } });
		} catch (e) {
			throw new GoogleError('offline', e instanceof Error ? e.message : 'Network error');
		}
		if (res.ok) return documentText((await res.json()) as DocsDocument);
		if (res.status === 401) {
			options.onBadToken?.(false);
			throw new GoogleError('auth-needed', 'Google sign-in expired. Tap Reconnect.', 401);
		}
		if (res.status === 403) {
			const reason = await errorReason(res);
			if (/SCOPE_INSUFFICIENT|insufficientPermissions/i.test(reason)) {
				options.onBadToken?.(true);
				throw new GoogleError(
					'auth-needed',
					'The app needs permission to read your Google Docs. Tap Reconnect and allow it.',
					403
				);
			}
			if (/SERVICE_DISABLED|accessNotConfigured/i.test(reason)) {
				throw new GoogleError(
					'api-disabled',
					'The Google Docs API is off in your Google Cloud project. Turn it on (see the setup steps in Settings, Google) and try again.',
					403
				);
			}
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
