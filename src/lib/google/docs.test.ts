import { describe, expect, it, vi } from 'vitest';
import { createDocsClient, documentText, parseDocId } from './docs';
import { isGoogleError } from './errors';

const ID = '1AbC_dEf-GhIjKlMnOpQrStUvWxYz0123456789';

describe('parseDocId', () => {
	it('reads the id from Doc URLs', () => {
		expect(parseDocId(`https://docs.google.com/document/d/${ID}/edit`)).toBe(ID);
		expect(parseDocId(`https://docs.google.com/document/d/${ID}/edit?tab=t.0#heading=h.1`)).toBe(
			ID
		);
		expect(parseDocId(`  https://docs.google.com/document/u/1/d/${ID}  `)).toBe(ID);
		expect(parseDocId(`http://docs.google.com/document/d/${ID}`)).toBe(ID);
	});
	it('accepts a bare id', () => {
		expect(parseDocId(ID)).toBe(ID);
		expect(parseDocId(` ${ID}\n`)).toBe(ID);
	});
	it('rejects everything else', () => {
		expect(parseDocId('')).toBeNull();
		expect(parseDocId('hello world')).toBeNull();
		expect(parseDocId('abc')).toBeNull();
		expect(parseDocId(`https://example.com/document/d/${ID}/edit`)).toBeNull();
		expect(parseDocId(`https://docs.google.com/spreadsheets/d/${ID}/edit`)).toBeNull();
		expect(parseDocId(`https://docs.google.com/document/d/short/edit`)).toBeNull();
	});
});

const para = (text: string) => ({ paragraph: { elements: [{ textRun: { content: text } }] } });

/** A fake Docs API answer with two tabs, a table and a table of contents. */
const DOC = {
	tabs: [
		{
			documentTab: {
				body: {
					content: [
						{ tableOfContents: { content: [para('Clase 1\n')] } },
						para('Clase 1\n'),
						para('hola = hello\n'),
						{
							table: {
								tableRows: [
									{ tableCells: [{ content: [para('perro\n')] }, { content: [para('dog\n')] }] }
								]
							}
						}
					]
				}
			},
			childTabs: [{ documentTab: { body: { content: [para('adiós = bye\n')] } } }]
		}
	]
};

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const googleError = (status: number, reason: string) =>
	json({ error: { code: status, status: 'PERMISSION_DENIED', details: [{ reason }] } }, status);

describe('documentText', () => {
	it('reads paragraphs, tables and every tab, skipping the table of contents', () => {
		expect(documentText(DOC)).toBe('Clase 1\nhola = hello\nperro\tdog\n\nadiós = bye');
	});
	it('falls back to body when there are no tabs', () => {
		expect(documentText({ body: { content: [para('uno\n'), para('dos\n')] } })).toBe('uno\ndos');
	});
	it('is empty for an empty Doc', () => {
		expect(documentText({})).toBe('');
	});
});

function setup(res: Response | Error) {
	const fetchMock = vi.fn<typeof fetch>(async () => {
		if (res instanceof Error) throw res;
		return res;
	});
	const getToken = vi.fn(async () => 'tok');
	const onBadToken = vi.fn();
	const client = createDocsClient({ getToken, fetch: fetchMock, onBadToken });
	return { client, fetchMock, getToken, onBadToken };
}

describe('fetchDocText', () => {
	it('reads the Doc with the Docs API and the token', async () => {
		const { client, fetchMock } = setup(json(DOC));
		expect(await client.fetchDocText(ID)).toBe('Clase 1\nhola = hello\nperro\tdog\n\nadiós = bye');
		const [url, init] = fetchMock.mock.calls[0];
		expect(String(url)).toBe(
			`https://docs.googleapis.com/v1/documents/${ID}?includeTabsContent=true`
		);
		expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
	});

	it.each([
		[403, 'no-access', /No access/],
		[404, 'not-found', /not found/],
		[401, 'auth-needed', /Reconnect/],
		[500, 'http', /500/]
	] as const)('maps %i to %s', async (status, kind, message) => {
		const { client } = setup(json({}, status));
		const err = await client.fetchDocText(ID).catch((e) => e);
		expect(isGoogleError(err, kind)).toBe(true);
		expect(err.status).toBe(status);
		expect(err.message).toMatch(message);
	});

	it('drops the token after a 401, without asking for consent again', async () => {
		const { client, onBadToken } = setup(json({}, 401));
		await client.fetchDocText(ID).catch(() => {});
		expect(onBadToken).toHaveBeenCalledWith(false);
	});

	it('asks for Reconnect when the token lacks the Docs scope', async () => {
		const { client, onBadToken } = setup(googleError(403, 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'));
		const err = await client.fetchDocText(ID).catch((e) => e);
		expect(isGoogleError(err, 'auth-needed')).toBe(true);
		expect(err.message).toMatch(/Reconnect/);
		expect(onBadToken).toHaveBeenCalledWith(true);
	});

	it('says when the Docs API is turned off', async () => {
		const { client, onBadToken } = setup(googleError(403, 'SERVICE_DISABLED'));
		const err = await client.fetchDocText(ID).catch((e) => e);
		expect(isGoogleError(err, 'api-disabled')).toBe(true);
		expect(err.message).toMatch(/Google Docs API/);
		expect(onBadToken).not.toHaveBeenCalled();
	});

	it('maps network failures to offline', async () => {
		const { client } = setup(new TypeError('Failed to fetch'));
		expect(isGoogleError(await client.fetchDocText(ID).catch((e) => e), 'offline')).toBe(true);
	});

	it('passes through a token error', async () => {
		const client = createDocsClient({
			getToken: async () => {
				throw new Error('popup closed');
			},
			fetch: vi.fn() as unknown as typeof fetch
		});
		await expect(client.fetchDocText(ID)).rejects.toThrow('popup closed');
	});
});
