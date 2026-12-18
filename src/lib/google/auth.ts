import { GoogleError } from './errors';
import type { GisApi, GisTokenClient, GisTokenResponse } from './gis';

/** Only files the app creates or the user picks (Picker). */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

/** Refresh this long before the token expires. */
const EXPIRY_MARGIN_MS = 60_000;

export type AuthStatus = 'disconnected' | 'connected' | 'needs-reconnect';

/** Remembers that the user connected (T2's `local_meta` can back this later). */
export interface ConnectedFlagStore {
	get(): boolean | Promise<boolean>;
	set(connected: boolean): void | Promise<void>;
}

export interface GoogleAuthOptions {
	/** The OAuth client ID (pasted in Settings). Empty or missing means "not configured". */
	clientId?: string | (() => string);
	flag: ConnectedFlagStore;
	/** Resolves to the `google` global once the GIS script is loaded. */
	loadGis?: () => Promise<GisApi>;
	now?: () => number;
}

export function loadGisScript(): Promise<GisApi> {
	const existing = (globalThis as { google?: GisApi }).google;
	if (existing?.accounts?.oauth2) return Promise.resolve(existing);
	return new Promise((resolve, reject) => {
		const script = document.createElement('script');
		script.src = GIS_SCRIPT_URL;
		script.async = true;
		script.onload = () => {
			const g = (globalThis as { google?: GisApi }).google;
			if (g?.accounts?.oauth2) resolve(g);
			else reject(new GoogleError('offline', 'Google sign-in script did not load'));
		};
		script.onerror = () => {
			script.remove();
			reject(new GoogleError('offline', 'Could not load the Google sign-in script'));
		};
		document.head.append(script);
	});
}

/**
 * Google token-model sign-in. The access token lives in memory only.
 * First connect must be called from a user tap (it opens Google's popup);
 * later tokens are requested silently.
 */
export function createGoogleAuth(options: GoogleAuthOptions) {
	const { flag, loadGis = loadGisScript, now = Date.now } = options;
	const readClientId = () =>
		(typeof options.clientId === 'function' ? options.clientId() : options.clientId)?.trim() ?? '';

	let token: string | null = null;
	let expiresAt = 0;
	let status: AuthStatus = 'disconnected';
	let client: GisTokenClient | null = null;
	let clientFor = '';
	let pending: Promise<string> | null = null;
	let resolvePending: ((t: string) => void) | null = null;
	let rejectPending: ((e: GoogleError) => void) | null = null;
	let gis: GisApi | null = null;
	const listeners = new Set<(s: AuthStatus) => void>();

	function setStatus(next: AuthStatus) {
		if (next === status) return;
		status = next;
		for (const l of listeners) l(next);
	}

	function settle(error: GoogleError | null, accessToken?: string) {
		const res = resolvePending;
		const rej = rejectPending;
		pending = resolvePending = rejectPending = null;
		if (error) rej?.(error);
		else res?.(accessToken!);
	}

	function onToken(response: GisTokenResponse) {
		if (response.error || !response.access_token) {
			token = null;
			setStatus('needs-reconnect');
			settle(
				new GoogleError('auth-needed', response.error_description ?? response.error ?? 'No token')
			);
			return;
		}
		token = response.access_token;
		expiresAt = now() + Number(response.expires_in ?? 3600) * 1000;
		setStatus('connected');
		void flag.set(true);
		settle(null, token);
	}

	/** Loads the Google script and creates the token client. Safe to call early. */
	async function getClient(): Promise<GisTokenClient> {
		const clientId = readClientId();
		if (!clientId) throw new GoogleError('auth-needed', 'Google client ID is not set');
		if (client && clientFor === clientId) return client;
		gis = await loadGis();
		clientFor = clientId;
		client = gis.accounts.oauth2.initTokenClient({
			client_id: clientId,
			scope: DRIVE_FILE_SCOPE,
			callback: onToken,
			error_callback: (err) => {
				token = null;
				setStatus('needs-reconnect');
				settle(new GoogleError('auth-needed', err.message ?? err.type));
			}
		});
		return client;
	}

	function request(prompt: string): Promise<string> {
		// One request at a time; concurrent callers share it.
		if (pending) return pending;
		pending = new Promise<string>((resolve, reject) => {
			resolvePending = resolve;
			rejectPending = reject;
		});
		const p = pending;
		if (client && clientFor === readClientId()) {
			// Ready: open the popup synchronously, inside the tap (iOS blocks it otherwise).
			client.requestAccessToken({ prompt });
		} else {
			getClient().then(
				(c) => c.requestAccessToken({ prompt }),
				(e) => settle(e instanceof GoogleError ? e : new GoogleError('offline', String(e)))
			);
		}
		return p;
	}

	return {
		get status() {
			return status;
		},
		get configured() {
			return readClientId() !== '';
		},
		onStatusChange(listener: (s: AuthStatus) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},

		/** Load Google's script ahead of the tap so connect() can open the popup at once. */
		async prepare(): Promise<void> {
			if (readClientId()) await getClient().catch(() => {});
		},

		/** First connect or Reconnect. Call from a button tap: shows Google's popup. */
		connect(): Promise<string> {
			return request('consent');
		},

		/** On app start: if the user connected before, try to get a token without a popup. */
		async restore(): Promise<AuthStatus> {
			if (!readClientId() || !(await flag.get())) return status;
			try {
				await request('');
			} catch {
				// request() already moved us to needs-reconnect for auth failures.
				if (status !== 'needs-reconnect') setStatus('needs-reconnect');
			}
			return status;
		},

		/** A valid token. Refreshes silently when it is about to expire. */
		async getToken(): Promise<string> {
			if (token && now() < expiresAt - EXPIRY_MARGIN_MS) return token;
			if (!(await flag.get()) && status === 'disconnected') {
				throw new GoogleError('auth-needed', 'Not connected to Google');
			}
			return request('');
		},

		/** Drop the cached token and get a new one (after a 401). */
		async refreshToken(): Promise<string> {
			token = null;
			return request('');
		},

		async disconnect(): Promise<void> {
			const old = token;
			token = null;
			expiresAt = 0;
			if (old && gis) gis.accounts.oauth2.revoke(old);
			await flag.set(false);
			setStatus('disconnected');
		}
	};
}

export type GoogleAuth = ReturnType<typeof createGoogleAuth>;
