import { GoogleError } from './errors';

export const DRIVE_FILE_NAME = 'langapp.sqlite';
export const DRIVE_FOLDER_NAME = 'langapp';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FIELDS = 'id,version,modifiedTime';

export interface DriveFileMeta {
	id: string;
	/** Drive's monotonically increasing version, as a string. */
	version: string;
	modifiedTime: string;
}

export interface DriveClientOptions {
	getToken: () => Promise<string>;
	/** Called once after a 401 to get a fresh token. */
	refreshToken: () => Promise<string>;
	fetch?: typeof fetch;
	sleep?: (ms: number) => Promise<void>;
	/** Retries after the first attempt when rate limited. */
	maxRetries?: number;
	fileName?: string;
	/** The Drive folder that holds the data file, or null when there is none yet. */
	getFolderId: () => string | null | Promise<string | null>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function createDriveClient(options: DriveClientOptions) {
	const doFetch = options.fetch ?? ((...args) => globalThis.fetch(...args));
	const sleep = options.sleep ?? defaultSleep;
	const maxRetries = options.maxRetries ?? 4;
	const fileName = options.fileName ?? DRIVE_FILE_NAME;

	/** Authorised fetch with one token refresh on 401 and backoff on 429/5xx rate limits. */
	async function send(url: string, init: RequestInit = {}): Promise<Response> {
		let token = await options.getToken();
		let refreshed = false;
		for (let attempt = 0; ; attempt++) {
			let res: Response;
			try {
				res = await doFetch(url, {
					...init,
					headers: { ...init.headers, Authorization: `Bearer ${token}` }
				});
			} catch (e) {
				throw new GoogleError('offline', e instanceof Error ? e.message : 'Network error');
			}
			if (res.ok) return res;
			if (res.status === 401) {
				if (refreshed) throw new GoogleError('auth-needed', 'Google rejected the token', 401);
				refreshed = true;
				token = await options.refreshToken();
				continue;
			}
			if (res.status === 404) throw new GoogleError('not-found', 'File not found', 404);
			const rateLimited =
				res.status === 429 ||
				(res.status === 403 && (await isRateLimit403(res))) ||
				res.status === 503;
			if (rateLimited) {
				if (attempt >= maxRetries) {
					throw new GoogleError('rate-limited', 'Google Drive is rate limiting us', res.status);
				}
				await sleep(retryDelay(res, attempt));
				continue;
			}
			if (res.status === 403) throw new GoogleError('auth-needed', 'Access denied', 403);
			throw new GoogleError('http', `Drive request failed (${res.status})`, res.status);
		}
	}

	async function folder(): Promise<string> {
		const id = await options.getFolderId();
		if (!id) throw new GoogleError('no-folder', 'No Drive folder yet');
		return id;
	}

	/**
	 * Finds the app's folder (oldest first, so every device picks the same one)
	 * or creates it. With the drive.file scope we only see folders this app made.
	 */
	async function ensureFolder(name = DRIVE_FOLDER_NAME): Promise<{ id: string; name: string }> {
		const params = new URLSearchParams({
			q: `name = '${name.replace(/['\\]/g, '\\$&')}' and mimeType = '${FOLDER_MIME}' and trashed = false`,
			fields: 'files(id,name)',
			orderBy: 'createdTime',
			pageSize: '1'
		});
		const res = await send(`${API}/files?${params}`);
		const body = (await res.json()) as { files?: { id: string; name: string }[] };
		const found = body.files?.[0];
		if (found) return found;
		const created = await send(`${API}/files?fields=id,name`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ name, mimeType: FOLDER_MIME })
		});
		return (await created.json()) as { id: string; name: string };
	}

	/** Finds the data file in the app's folder, or null. */
	async function find(): Promise<DriveFileMeta | null> {
		const parent = await folder();
		const params = new URLSearchParams({
			q: `name = '${fileName}' and '${parent}' in parents and trashed = false`,
			fields: `files(${FIELDS})`,
			pageSize: '1'
		});
		const res = await send(`${API}/files?${params}`);
		const body = (await res.json()) as { files?: DriveFileMeta[] };
		return body.files?.[0] ?? null;
	}

	async function getMetadata(id: string): Promise<DriveFileMeta> {
		const res = await send(`${API}/files/${encodeURIComponent(id)}?fields=${FIELDS}`);
		return (await res.json()) as DriveFileMeta;
	}

	async function download(id: string): Promise<Uint8Array> {
		const res = await send(`${API}/files/${encodeURIComponent(id)}?alt=media`);
		return new Uint8Array(await res.arrayBuffer());
	}

	async function create(bytes: Uint8Array): Promise<DriveFileMeta> {
		const parent = await folder();
		const res = await send(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, {
			method: 'POST',
			...multipart({ name: fileName, parents: [parent] }, bytes)
		});
		return (await res.json()) as DriveFileMeta;
	}

	async function update(id: string, bytes: Uint8Array): Promise<DriveFileMeta> {
		const res = await send(
			`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=multipart&fields=${FIELDS}`,
			{ method: 'PATCH', ...multipart({}, bytes) }
		);
		return (await res.json()) as DriveFileMeta;
	}

	/** The signed-in account's email (works with the drive.file scope). */
	async function getUserEmail(): Promise<string | null> {
		const res = await send(`${API}/about?fields=user(emailAddress)`);
		const body = (await res.json()) as { user?: { emailAddress?: string } };
		return body.user?.emailAddress ?? null;
	}

	return { getUserEmail, ensureFolder, find, getMetadata, download, create, update };
}

export type DriveClient = ReturnType<typeof createDriveClient>;

function multipart(metadata: object, bytes: Uint8Array): { headers: HeadersInit; body: Blob } {
	const boundary = `langapp-${Math.random().toString(36).slice(2)}`;
	const body = new Blob([
		`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
		JSON.stringify(metadata),
		`\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
		bytes as BlobPart,
		`\r\n--${boundary}--`
	]);
	return { headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body };
}

async function isRateLimit403(res: Response): Promise<boolean> {
	try {
		const body = (await res.clone().json()) as { error?: { errors?: { reason?: string }[] } };
		return (body.error?.errors ?? []).some((e) =>
			['rateLimitExceeded', 'userRateLimitExceeded'].includes(e.reason ?? '')
		);
	} catch {
		return false;
	}
}

function retryDelay(res: Response, attempt: number): number {
	const retryAfter = Number(res.headers.get('Retry-After'));
	if (retryAfter > 0) return retryAfter * 1000;
	return 500 * 2 ** attempt + Math.floor(Math.random() * 250);
}
