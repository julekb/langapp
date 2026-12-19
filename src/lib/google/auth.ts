import { logInfo } from '../debug/log';
import { GoogleError } from './errors';
import type { GisApi, GisTokenClient, GisTokenResponse } from './gis';

/** Only files the app creates. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/** Read Google Docs the user can open (Docs API). Asked for only when importing a Doc. */
export const DOCS_READONLY_SCOPE = 'https://www.googleapis.com/auth/documents.readonly';
export const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

/** Refresh this long before the token expires. */
const EXPIRY_MARGIN_MS = 60_000;
/** Give up on a silent token request after this long, so sync never hangs on it. */
export const SILENT_TIMEOUT_MS = 20_000;

export type AuthStatus = 'disconnected' | 'connected' | 'needs-reconnect';

/** Remembers that the user connected (T2's `local_meta` can back this later). */
export interface ConnectedFlagStore {
	get(): boolean | Promise<boolean>;
	set(connected: boolean): void | Promise<void>;
}

/** The account's email, used as a hint so silent sign-in picks the right account. */
export interface LoginHintStore {
	get(): string | null | Promise<string | null>;
	set(hint: string): void | Promise<void>;
}

export interface SavedToken {
	token: string;
	expiresAt: number;
}

/** Keeps the access token across app restarts (it expires after about an hour). */
export interface TokenStore {
	get(): SavedToken | null;
	set(value: SavedToken | null): void;
}

export interface GoogleAuthOptions {
	/** Where to keep the token between app starts. */
	tokenStore?: TokenStore;
	/** True where a token request without a user tap always fails (iOS blocks the window). */
	needsTapForToken?: () => boolean;
	hint?: LoginHintStore;
	/** Called after each new token (e.g. to remember the account email). */
	onToken?: (token: string) => void;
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
		logInfo('google', `Auth status: ${status} -> ${next}`);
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
		options.tokenStore?.set({ token, expiresAt });
		setStatus('connected');
		void flag.set(true);
		options.onToken?.(token);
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

	/** `prompt: 'none'` never shows UI: Google fails with an error if a tap is needed. */
	const SILENT = 'none';

	async function overrides(prompt: string) {
		const hint = prompt === SILENT ? await options.hint?.get() : null;
		return hint ? { prompt, login_hint: hint } : { prompt };
	}

	function request(prompt: string, knownHint?: string | null): Promise<string> {
		// One request at a time; concurrent callers share it.
		if (pending) return pending;
		pending = new Promise<string>((resolve, reject) => {
			resolvePending = resolve;
			rejectPending = reject;
		});
		const p = pending;
		const fail = (e: unknown) =>
			settle(e instanceof GoogleError ? e : new GoogleError('offline', String(e)));
		if (prompt === SILENT) {
			// Google sometimes never answers a silent request (blocked window): don't wait forever.
			const timer = setTimeout(() => {
				if (pending !== p) return;
				logInfo('google', `Silent sign-in gave no answer in ${SILENT_TIMEOUT_MS}ms`);
				setStatus('needs-reconnect');
				settle(new GoogleError('auth-needed', 'Silent sign-in timed out'));
			}, SILENT_TIMEOUT_MS);
			void p.then(
				() => clearTimeout(timer),
				() => clearTimeout(timer)
			);
		}
		if (prompt !== SILENT && client && clientFor === readClientId()) {
			// Ready: open the popup synchronously, inside the tap (iOS blocks it otherwise).
			client.requestAccessToken(knownHint ? { prompt, login_hint: knownHint } : { prompt });
		} else {
			Promise.all([getClient(), overrides(prompt)]).then(([c, o]) => c.requestAccessToken(o), fail);
		}
		return p;
	}

	/**
	 * A new token without a tap. Where that can't work (iOS blocks Google's window), pause sync
	 * at once instead: changes stay on the device until Reconnect, Sync now or the next open.
	 */
	function silentOrPause(): Promise<string> {
		if (options.needsTapForToken?.()) {
			token = null;
			setStatus('needs-reconnect');
			return Promise.reject(new GoogleError('auth-needed', 'Token expired; needs a tap'));
		}
		return request(SILENT);
	}

	const extra = new Map<string, { token: string; expiresAt: number }>();
	/** Scopes to ask for again with the consent screen (the user unchecked them before). */
	const askAgain = new Set<string>();

	/**
	 * A token that also covers `scope`, for features that need more than sync
	 * (e.g. reading a Doc). Asked for on demand, never at sign-in. The first call
	 * shows Google's consent popup, so call it from a user tap. Cached in memory.
	 */
	async function getScopedToken(scope: string): Promise<string> {
		const cached = extra.get(scope);
		if (cached && now() < cached.expiresAt - EXPIRY_MARGIN_MS) return cached.token;
		const clientId = readClientId();
		if (!clientId)
			throw new GoogleError('auth-needed', 'Paste your Google client ID in Settings first.');
		const api = gis ?? (await loadGis());
		return new Promise<string>((resolve, reject) => {
			const scoped = api.accounts.oauth2.initTokenClient({
				client_id: clientId,
				scope,
				include_granted_scopes: true,
				callback: (response) => {
					if (response.error || !response.access_token) {
						reject(
							new GoogleError(
								'auth-needed',
								response.error_description ?? response.error ?? 'No token'
							)
						);
						return;
					}
					// Google lets the user uncheck a permission: then the token lacks it.
					if (typeof response.scope === 'string' && !response.scope.split(' ').includes(scope)) {
						askAgain.add(scope);
						reject(
							new GoogleError(
								'auth-needed',
								'Google did not give the app permission to read your Docs. Tap Reconnect and tick the box.'
							)
						);
						return;
					}
					askAgain.delete(scope);
					const token = response.access_token;
					extra.set(scope, {
						token,
						expiresAt: now() + Number(response.expires_in ?? 3600) * 1000
					});
					resolve(token);
				},
				error_callback: (err) => reject(new GoogleError('auth-needed', err.message ?? err.type))
			});
			// Granted before: no consent screen, Google just returns a token.
			const prompt = askAgain.has(scope) ? 'consent' : extra.has(scope) ? SILENT : '';
			scoped.requestAccessToken({ prompt });
		});
	}

	/**
	 * Drop the cached token for `scope` (Google rejected it). With `missing`, the token lacked
	 * the scope, so the next request shows the consent screen.
	 */
	function forgetScope(scope: string, missing = true) {
		extra.delete(scope);
		if (missing) askAgain.add(scope);
	}

	return {
		getScopedToken,
		forgetScope,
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
			// Seen this account before: skip the consent screen, just pick the account.
			const known = options.hint?.get();
			const hint = typeof known === 'string' ? known : null;
			return request(hint ? '' : 'consent', hint);
		},

		/** On app start: if the user connected before, try to get a token without a popup. */
		async restore(): Promise<AuthStatus> {
			if (!readClientId() || !(await flag.get())) return status;
			if (token && now() < expiresAt - EXPIRY_MARGIN_MS) return status;
			const saved = options.tokenStore?.get();
			if (saved && now() < saved.expiresAt - EXPIRY_MARGIN_MS) {
				// Still valid from the last app start: no sign-in needed.
				token = saved.token;
				expiresAt = saved.expiresAt;
				logInfo(
					'google',
					`Using saved token (valid ${Math.round((expiresAt - now()) / 60000)} more min)`
				);
				setStatus('connected');
				void getClient().catch(() => {});
				return status;
			}
			if (options.needsTapForToken?.()) {
				// Google's silent sign-in still opens a window, which iOS blocks without a tap.
				// Skip the doomed attempt: load the script so the Reconnect tap opens at once.
				logInfo('google', 'Silent sign-in needs a tap on this device; showing Reconnect');
				await getClient().catch(() => {});
				setStatus('needs-reconnect');
				return status;
			}
			try {
				await request(SILENT);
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
			return silentOrPause();
		},

		/** Drop the cached token and get a new one (after a 401). */
		async refreshToken(): Promise<string> {
			token = null;
			options.tokenStore?.set(null);
			return silentOrPause();
		},

		async disconnect(): Promise<void> {
			const old = token;
			token = null;
			expiresAt = 0;
			options.tokenStore?.set(null);
			if (old && gis) gis.accounts.oauth2.revoke(old);
			extra.clear();
			await flag.set(false);
			setStatus('disconnected');
		}
	};
}

export type GoogleAuth = ReturnType<typeof createGoogleAuth>;
