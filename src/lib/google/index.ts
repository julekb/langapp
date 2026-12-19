import { getRepos } from '../db/index';
import { appIdFromClientId, createGoogleConfig } from './config';
import { createGoogleAuth, type ConnectedFlagStore } from './auth';
import { createDriveClient, type DriveClient } from './drive';
import { pickFolder, pickerConfigured, type PickedFolder } from './picker';

export * from './auth';
export * from './drive';
export * from './errors';
export { looksLikeClientId, type GoogleConfig } from './config';
export { pickFolder, pickerConfigured, type PickedFolder } from './picker';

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

/** Client ID and API key, pasted in Settings and stored in `local_meta`. */
export const googleConfig = createGoogleConfig(async () => (await getRepos()).meta);

const HINT_KEY = 'langapp.google.hint';

/** Account email, remembered so silent sign-in can pick the same account. */
const localStorageHint = {
	get: () => globalThis.localStorage?.getItem(HINT_KEY) ?? null,
	set: (hint: string) => globalThis.localStorage?.setItem(HINT_KEY, hint)
};

/** App-wide instances. */
export const googleAuth = createGoogleAuth({
	clientId: () => googleConfig.current.clientId,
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

const FOLDER_ID_KEY = 'drive_folder_id';
const FOLDER_NAME_KEY = 'drive_folder_name';

/** The Drive folder the user chose (kept in `local_meta`, per device). */
export async function getChosenFolder(): Promise<PickedFolder | null> {
	const { meta } = await getRepos();
	const id = await meta.get(FOLDER_ID_KEY);
	if (!id) return null;
	return { id, name: (await meta.get(FOLDER_NAME_KEY)) ?? 'Chosen folder' };
}

export async function setChosenFolder(folder: PickedFolder): Promise<void> {
	const { meta } = await getRepos();
	await meta.set(FOLDER_ID_KEY, folder.id);
	await meta.set(FOLDER_NAME_KEY, folder.name);
	// A new folder has a different file: forget the old Drive version.
	await meta.set('sync_drive_version', '');
}

export const googlePicker = {
	get configured() {
		const { clientId, apiKey } = googleConfig.current;
		return pickerConfigured({ apiKey, appId: appIdFromClientId(clientId) });
	},
	async choose(): Promise<PickedFolder | null> {
		const token = await googleAuth.getToken();
		const { clientId, apiKey } = googleConfig.current;
		return pickFolder(token, { apiKey, appId: appIdFromClientId(clientId) });
	}
};

export const drive: DriveClient = createDriveClient({
	getFolderId: async () => (await getChosenFolder())?.id ?? null,
	getToken: () => googleAuth.getToken(),
	refreshToken: () => googleAuth.refreshToken()
});
