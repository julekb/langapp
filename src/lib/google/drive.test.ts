import { describe, expect, it, vi } from 'vitest';
import { createDriveClient } from './drive';
import { isGoogleError } from './errors';

const json = (body: unknown, status = 200, headers: HeadersInit = {}) =>
	new Response(JSON.stringify(body), { status, headers });

function setup(responses: (Response | Error)[], folderId: string | null = 'folder1') {
	const calls: { url: string; init: RequestInit }[] = [];
	const fetchMock = vi.fn(async (url: RequestInfo | URL, init: RequestInit = {}) => {
		calls.push({ url: String(url), init });
		const next = responses.shift();
		if (!next) throw new Error('unexpected request');
		if (next instanceof Error) throw next;
		return next;
	});
	const getToken = vi.fn(async () => 'tok1');
	const refreshToken = vi.fn(async () => 'tok2');
	const sleep = vi.fn(async () => {});
	const client = createDriveClient({
		getToken,
		refreshToken,
		sleep,
		getFolderId: () => folderId,
		fetch: fetchMock as unknown as typeof fetch
	});
	return { client, calls, getToken, refreshToken, sleep };
}

const meta = { id: 'f1', version: '7', modifiedTime: '2026-12-18T10:00:00.000Z' };

describe('drive client', () => {
	it('finds the file in the chosen folder by name', async () => {
		const { client, calls } = setup([json({ files: [meta] })]);
		expect(await client.find()).toEqual(meta);
		const url = new URL(calls[0].url);
		expect(url.searchParams.get('spaces')).toBeNull();
		expect(url.searchParams.get('q')).toContain("'folder1' in parents");
		expect(url.searchParams.get('q')).toContain("name = 'langapp.sqlite'");
		expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok1');
	});

	it('fails with no-folder when none is chosen', async () => {
		const { client, calls } = setup([], null);
		await expect(client.find()).rejects.toSatisfy((e) => isGoogleError(e, 'no-folder'));
		await expect(client.create(new Uint8Array([1]))).rejects.toSatisfy((e) =>
			isGoogleError(e, 'no-folder')
		);
		expect(calls).toHaveLength(0);
	});

	it('uses the existing langapp folder', async () => {
		const { client, calls } = setup([json({ files: [{ id: 'd1', name: 'langapp' }] })], null);
		expect(await client.ensureFolder()).toEqual({ id: 'd1', name: 'langapp' });
		const url = new URL(calls[0].url);
		expect(url.searchParams.get('q')).toContain("name = 'langapp'");
		expect(url.searchParams.get('q')).toContain("mimeType = 'application/vnd.google-apps.folder'");
		expect(url.searchParams.get('orderBy')).toBe('createdTime');
		expect(calls).toHaveLength(1);
	});

	it('creates the langapp folder when there is none', async () => {
		const { client, calls } = setup(
			[json({ files: [] }), json({ id: 'd2', name: 'langapp' })],
			null
		);
		expect(await client.ensureFolder()).toEqual({ id: 'd2', name: 'langapp' });
		expect(calls[1].init.method).toBe('POST');
		expect(JSON.parse(calls[1].init.body as string)).toEqual({
			name: 'langapp',
			mimeType: 'application/vnd.google-apps.folder'
		});
	});

	it('returns null when no file exists', async () => {
		const { client } = setup([json({ files: [] })]);
		expect(await client.find()).toBeNull();
	});

	it('reads metadata', async () => {
		const { client, calls } = setup([json(meta)]);
		expect(await client.getMetadata('f1')).toEqual(meta);
		expect(calls[0].url).toContain('/files/f1?fields=id,version,modifiedTime');
	});

	it('downloads bytes', async () => {
		const { client, calls } = setup([new Response(new Uint8Array([1, 2, 3]))]);
		expect(await client.download('f1')).toEqual(new Uint8Array([1, 2, 3]));
		expect(calls[0].url).toContain('alt=media');
	});

	it('creates with a multipart upload into the chosen folder', async () => {
		const { client, calls } = setup([json(meta)]);
		expect(await client.create(new Uint8Array([9, 8]))).toEqual(meta);
		expect(calls[0].init.method).toBe('POST');
		expect(calls[0].url).toContain('uploadType=multipart');
		const headers = calls[0].init.headers as Record<string, string>;
		expect(headers['Content-Type']).toMatch(/^multipart\/related; boundary=/);
		const text = await (calls[0].init.body as Blob).text();
		expect(text).toContain('"name":"langapp.sqlite"');
		expect(text).toContain('"parents":["folder1"]');
	});

	it('updates with PATCH', async () => {
		const { client, calls } = setup([json({ ...meta, version: '8' })]);
		expect((await client.update('f1', new Uint8Array([1]))).version).toBe('8');
		expect(calls[0].init.method).toBe('PATCH');
		expect(calls[0].url).toContain('/upload/drive/v3/files/f1');
	});

	it('refreshes the token once on 401 and retries', async () => {
		const { client, calls, refreshToken } = setup([json({}, 401), json(meta)]);
		await client.getMetadata('f1');
		expect(refreshToken).toHaveBeenCalledTimes(1);
		expect((calls[1].init.headers as Record<string, string>).Authorization).toBe('Bearer tok2');
	});

	it('throws auth-needed when 401 repeats', async () => {
		const { client } = setup([json({}, 401), json({}, 401)]);
		await expect(client.getMetadata('f1')).rejects.toSatisfy((e) =>
			isGoogleError(e, 'auth-needed')
		);
	});

	it('maps 404 to not-found', async () => {
		const { client } = setup([json({}, 404)]);
		await expect(client.getMetadata('x')).rejects.toSatisfy((e) => isGoogleError(e, 'not-found'));
	});

	it('maps network failure to offline', async () => {
		const { client } = setup([new TypeError('Failed to fetch')]);
		await expect(client.find()).rejects.toSatisfy((e) => isGoogleError(e, 'offline'));
	});

	it('retries 429 with backoff, then succeeds', async () => {
		const { client, sleep } = setup([json({}, 429), json({}, 429), json(meta)]);
		await client.getMetadata('f1');
		expect(sleep).toHaveBeenCalledTimes(2);
	});

	it('honours Retry-After', async () => {
		const { client, sleep } = setup([json({}, 429, { 'Retry-After': '3' }), json(meta)]);
		await client.getMetadata('f1');
		expect(sleep).toHaveBeenCalledWith(3000);
	});

	it('treats a 403 rateLimitExceeded as rate limiting', async () => {
		const body = { error: { errors: [{ reason: 'userRateLimitExceeded' }] } };
		const { client, sleep } = setup([json(body, 403), json(meta)]);
		await client.getMetadata('f1');
		expect(sleep).toHaveBeenCalledTimes(1);
	});

	it('gives up with rate-limited after the retries', async () => {
		const { client } = setup(Array.from({ length: 10 }, () => json({}, 429)));
		await expect(client.find()).rejects.toSatisfy((e) => isGoogleError(e, 'rate-limited'));
	});

	it('maps a plain 403 to auth-needed and other errors to http', async () => {
		const a = setup([json({}, 403)]);
		await expect(a.client.find()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
		const b = setup([json({}, 500)]);
		await expect(b.client.find()).rejects.toSatisfy((e) => isGoogleError(e, 'http'));
	});
});
