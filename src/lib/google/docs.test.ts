import { describe, expect, it, vi } from 'vitest';
import { createDocsClient, parseDocId } from './docs';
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

function setup(res: Response | Error) {
	const fetchMock = vi.fn<typeof fetch>(async () => {
		if (res instanceof Error) throw res;
		return res;
	});
	const getToken = vi.fn(async () => 'tok');
	const client = createDocsClient({ getToken, fetch: fetchMock });
	return { client, fetchMock, getToken };
}

describe('fetchDocText', () => {
	it('exports the Doc as plain text with the token', async () => {
		const { client, fetchMock } = setup(new Response('hola\nadiós'));
		expect(await client.fetchDocText(ID)).toBe('hola\nadiós');
		const [url, init] = fetchMock.mock.calls[0];
		expect(String(url)).toBe(
			`https://www.googleapis.com/drive/v3/files/${ID}/export?mimeType=text/plain`
		);
		expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
	});

	it.each([
		[403, 'no-access', /No access/],
		[404, 'not-found', /not found/],
		[401, 'auth-needed', /token/],
		[500, 'http', /500/]
	] as const)('maps %i to %s', async (status, kind, message) => {
		const { client } = setup(new Response('{}', { status }));
		const err = await client.fetchDocText(ID).catch((e) => e);
		expect(isGoogleError(err, kind)).toBe(true);
		expect(err.status).toBe(status);
		expect(err.message).toMatch(message);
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
