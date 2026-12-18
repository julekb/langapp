import {
	PUBLIC_GOOGLE_API_KEY,
	PUBLIC_GOOGLE_APP_ID,
	PUBLIC_GOOGLE_CLIENT_ID
} from '$app/env/public';
import { getRepos } from '../db/index';
import { createGoogleAuth, type ConnectedFlagStore } from './auth';
import { createDriveClient } from './drive';
import { pickFolder, pickerConfigured, type PickedFolder } from './picker';

export * from './auth';
export * from './drive';
export * from './errors';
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

/** App-wide instances. */
export const googleAuth = createGoogleAuth({
	clientId: PUBLIC_GOOGLE_CLIENT_ID,
	flag: localStorageFlag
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
	configured: pickerConfigured({ apiKey: PUBLIC_GOOGLE_API_KEY, appId: PUBLIC_GOOGLE_APP_ID }),
	/** Call straight from a tap; the token is already cached once connected. */
	async choose(): Promise<PickedFolder | null> {
		const token = await googleAuth.getToken();
		return pickFolder(token, { apiKey: PUBLIC_GOOGLE_API_KEY, appId: PUBLIC_GOOGLE_APP_ID });
	}
};

export const drive = createDriveClient({
	getFolderId: async () => (await getChosenFolder())?.id ?? null,
	getToken: () => googleAuth.getToken(),
	refreshToken: () => googleAuth.refreshToken()
});
