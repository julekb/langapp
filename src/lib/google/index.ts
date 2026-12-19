import { isIOS } from '../platform/index';
import { getRepos } from '../db/index';
import { createGoogleConfig } from './config';
import { createGoogleAuth, DOCS_READONLY_SCOPE, type ConnectedFlagStore } from './auth';
import { createDriveClient, type DriveClient } from './drive';
import { createDocsClient, type DocsClient } from './docs';

export * from './auth';
export * from './drive';
export * from './docs';
export * from './errors';
export { looksLikeClientId, type GoogleConfig } from './config';

const FLAG_KEY = 'langapp.google.connected';

/**
 * Stopgap flag store (localStorage). Once T2 lands, wire this to `local_meta`
 * by passing a store to `createGoogleAuth` instead.
 */
const localStorageFlag: ConnectedFlagStore = {
	get: () => globalThis.localStorage?.getItem(FLAG_KEY) === '1',
	set: (connected) => {
		if (connected) globalThis.localStorage?.setItem(FLAG_KEY, '1');
		else globalThis.localStorage?.removeItem(FLAG_KEY);
	}
};

/** True when Google was connected on this device (even if it now needs Reconnect). */
export const googleWasConnected = () => localStorageFlag.get() === true;

/** Client ID, pasted in Settings and stored in `local_meta`. */
export const googleConfig = createGoogleConfig(async () => (await getRepos()).meta);

const HINT_KEY = 'langapp.google.hint';

/** Account email, remembered so silent sign-in can pick the same account. */
const localStorageHint = {
	get: () => globalThis.localStorage?.getItem(HINT_KEY) ?? null,
	set: (hint: string) => globalThis.localStorage?.setItem(HINT_KEY, hint)
};

const TOKEN_KEY = 'langapp.googleToken';

/** App-wide instances. */
export const googleAuth = createGoogleAuth({
	clientId: () => googleConfig.current.clientId,
	needsTapForToken: isIOS,
	tokenStore: {
		get: () => {
			try {
				const v = JSON.parse(globalThis.localStorage?.getItem(TOKEN_KEY) ?? 'null');
				return v && typeof v.token === 'string' && typeof v.expiresAt === 'number' ? v : null;
			} catch {
				return null;
			}
		},
		set: (v) => {
			if (v) globalThis.localStorage?.setItem(TOKEN_KEY, JSON.stringify(v));
			else globalThis.localStorage?.removeItem(TOKEN_KEY);
		}
	},
	flag: localStorageFlag,
	hint: localStorageHint,
	onToken: () => {
		if (localStorageHint.get()) return;
		// First token on this device: learn which account it is.
		void drive
			.getUserEmail()
			.then((email) => email && localStorageHint.set(email))
			.catch(() => {});
	}
});

// New keys: a folder chosen with the old picker is ignored, so every device
// ends up in the same auto-created "langapp" folder.
const FOLDER_ID_KEY = 'drive_app_folder_id';
const FOLDER_NAME_KEY = 'drive_app_folder_name';

export interface DriveFolder {
	id: string;
	name: string;
}

/** The Drive folder used for sync (kept in `local_meta`, per device). */
export async function getDriveFolder(): Promise<DriveFolder | null> {
	const { meta } = await getRepos();
	const id = await meta.get(FOLDER_ID_KEY);
	if (!id) return null;
	return { id, name: (await meta.get(FOLDER_NAME_KEY)) ?? 'langapp' };
}

let finding: Promise<DriveFolder> | null = null;

/** The stored folder, or the "langapp" folder in Drive (found or created on first sync). */
async function folderIdForSync(): Promise<string> {
	const stored = await getDriveFolder();
	if (stored) return stored.id;
	finding ??= (async () => {
		const found = await drive.ensureFolder();
		const { meta } = await getRepos();
		await meta.set(FOLDER_ID_KEY, found.id);
		await meta.set(FOLDER_NAME_KEY, found.name);
		// A different folder means a different file: forget the old Drive version.
		await meta.set('sync_drive_version', '');
		return found;
	})().finally(() => (finding = null));
	return (await finding).id;
}

export const drive: DriveClient = createDriveClient({
	getFolderId: folderIdForSync,
	getToken: () => googleAuth.getToken(),
	refreshToken: () => googleAuth.refreshToken()
});

/** Doc import. Asks for the extra read scope on first use (call from a tap). */
export const docs: DocsClient = createDocsClient({
	getToken: () => googleAuth.getScopedToken(DOCS_READONLY_SCOPE),
	onBadToken: (missing) => googleAuth.forgetScope(DOCS_READONLY_SCOPE, missing)
});
