import { PUBLIC_GOOGLE_CLIENT_ID } from '$app/env/public';
import { createGoogleAuth, type ConnectedFlagStore } from './auth';
import { createDriveClient } from './drive';

export * from './auth';
export * from './drive';
export * from './errors';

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

export const drive = createDriveClient({
	getToken: () => googleAuth.getToken(),
	refreshToken: () => googleAuth.refreshToken()
});
