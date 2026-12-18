import { GoogleError } from './errors';

export const PICKER_SCRIPT_URL = 'https://apis.google.com/js/api.js';

export interface PickedFolder {
	id: string;
	name: string;
}

/** The small part of the Google Picker API that we use. */
interface PickerApi {
	picker: {
		Action: { PICKED: string; CANCEL: string };
		ViewId: { FOLDERS: string };
		Response: { ACTION: string; DOCUMENTS: string };
		Document: { ID: string; NAME: string };
		DocsView: new (viewId: string) => PickerView;
		PickerBuilder: new () => PickerBuilder;
	};
}
interface PickerView {
	setIncludeFolders(v: boolean): PickerView;
	setSelectFolderEnabled(v: boolean): PickerView;
	setMimeTypes(v: string): PickerView;
}
interface PickerBuilder {
	addView(v: PickerView): PickerBuilder;
	setOAuthToken(t: string): PickerBuilder;
	setDeveloperKey(k: string): PickerBuilder;
	setAppId(id: string): PickerBuilder;
	setTitle(t: string): PickerBuilder;
	setCallback(cb: (data: Record<string, unknown>) => void): PickerBuilder;
	build(): { setVisible(v: boolean): void };
}
interface GapiGlobal {
	load(name: string, opts: { callback: () => void; onerror?: () => void }): void;
}

export interface PickerConfig {
	apiKey?: string;
	appId?: string;
}

export const pickerConfigured = (c: PickerConfig) => !!c.apiKey?.trim() && !!c.appId?.trim();

function loadPickerApi(): Promise<PickerApi> {
	const win = globalThis as { gapi?: GapiGlobal; google?: Partial<PickerApi> };
	const ready = () => win.google?.picker as PickerApi['picker'] | undefined;
	const loadModule = (resolve: (a: PickerApi) => void, reject: (e: GoogleError) => void) =>
		win.gapi!.load('picker', {
			callback: () => resolve({ picker: ready()! }),
			onerror: () => reject(new GoogleError('offline', 'Could not load the Google folder picker'))
		});
	return new Promise((resolve, reject) => {
		if (win.gapi) return loadModule(resolve, reject);
		const script = document.createElement('script');
		script.src = PICKER_SCRIPT_URL;
		script.async = true;
		script.onload = () => loadModule(resolve, reject);
		script.onerror = () => {
			script.remove();
			reject(new GoogleError('offline', 'Could not load the Google folder picker'));
		};
		document.head.append(script);
	});
}

/**
 * Shows Google's folder picker. Resolves with the chosen folder, or null if
 * the user cancels. Needs a valid access token (call from a user tap).
 */
export async function pickFolder(
	token: string,
	config: PickerConfig,
	load: () => Promise<PickerApi> = loadPickerApi
): Promise<PickedFolder | null> {
	if (!pickerConfigured(config)) {
		throw new GoogleError(
			'auth-needed',
			'PUBLIC_GOOGLE_API_KEY or PUBLIC_GOOGLE_APP_ID is not set'
		);
	}
	const { picker } = await load();
	return new Promise((resolve) => {
		const view = new picker.DocsView(picker.ViewId.FOLDERS)
			.setIncludeFolders(true)
			.setSelectFolderEnabled(true)
			.setMimeTypes('application/vnd.google-apps.folder');
		new picker.PickerBuilder()
			.addView(view)
			.setOAuthToken(token)
			.setDeveloperKey(config.apiKey!.trim())
			.setAppId(config.appId!.trim())
			.setTitle('Choose a folder for Langapp data')
			.setCallback((data) => {
				const action = data[picker.Response.ACTION];
				if (action === picker.Action.PICKED) {
					const docs = data[picker.Response.DOCUMENTS] as Record<string, string>[];
					const doc = docs?.[0];
					if (doc) resolve({ id: doc[picker.Document.ID], name: doc[picker.Document.NAME] });
					else resolve(null);
				} else if (action === picker.Action.CANCEL) {
					resolve(null);
				}
			})
			.build()
			.setVisible(true);
	});
}
