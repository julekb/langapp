/** Google client ID and API key, pasted in Settings and kept on this device. */
export interface GoogleConfig {
	clientId: string;
	apiKey: string;
}

export interface ConfigMeta {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
}

export const CLIENT_ID_KEY = 'google_client_id';
export const API_KEY_KEY = 'google_api_key';

/** A client ID looks like `1234567890-abc.apps.googleusercontent.com`. */
export const looksLikeClientId = (v: string) =>
	/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(v);

/** The Cloud project number is the first part of the client ID (the Picker needs it). */
export const appIdFromClientId = (clientId: string) => clientId.split('-')[0] ?? '';

export function createGoogleConfig(meta: () => Promise<ConfigMeta>) {
	let current: GoogleConfig = { clientId: '', apiKey: '' };
	let loaded: Promise<GoogleConfig> | null = null;

	return {
		/** Synchronous read of what has been loaded so far (call `load()` first). */
		get current() {
			return current;
		},
		load(): Promise<GoogleConfig> {
			loaded ??= (async () => {
				const m = await meta();
				current = {
					clientId: (await m.get(CLIENT_ID_KEY)) ?? '',
					apiKey: (await m.get(API_KEY_KEY)) ?? ''
				};
				return current;
			})();
			loaded.catch(() => (loaded = null));
			return loaded;
		},
		async save(next: GoogleConfig): Promise<GoogleConfig> {
			const m = await meta();
			const clean = { clientId: next.clientId.trim(), apiKey: next.apiKey.trim() };
			await m.set(CLIENT_ID_KEY, clean.clientId);
			await m.set(API_KEY_KEY, clean.apiKey);
			current = clean;
			loaded = Promise.resolve(current);
			return current;
		}
	};
}
