/** Google client ID, pasted in Settings and kept on this device. */
export interface GoogleConfig {
	clientId: string;
}

export interface ConfigMeta {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
}

export const CLIENT_ID_KEY = 'google_client_id';

/** A client ID looks like `1234567890-abc.apps.googleusercontent.com`. */
export const looksLikeClientId = (v: string) =>
	/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(v);

export function createGoogleConfig(meta: () => Promise<ConfigMeta>) {
	let current: GoogleConfig = { clientId: '' };
	let loaded: Promise<GoogleConfig> | null = null;

	return {
		/** Synchronous read of what has been loaded so far (call `load()` first). */
		get current() {
			return current;
		},
		load(): Promise<GoogleConfig> {
			loaded ??= (async () => {
				const m = await meta();
				current = { clientId: (await m.get(CLIENT_ID_KEY)) ?? '' };
				return current;
			})();
			loaded.catch(() => (loaded = null));
			return loaded;
		},
		async save(next: GoogleConfig): Promise<GoogleConfig> {
			const m = await meta();
			const clean = { clientId: next.clientId.trim() };
			await m.set(CLIENT_ID_KEY, clean.clientId);
			current = clean;
			loaded = Promise.resolve(current);
			return current;
		}
	};
}
