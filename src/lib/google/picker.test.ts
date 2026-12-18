import { describe, expect, it } from 'vitest';
import { isGoogleError } from './errors';
import { pickFolder, pickerConfigured } from './picker';

describe('pickFolder', () => {
	it('needs an API key and app id', async () => {
		expect(pickerConfigured({ apiKey: 'k' })).toBe(false);
		await expect(pickFolder('tok', {})).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
	});

	function fakeApi(response: Record<string, unknown>) {
		const seen: Record<string, unknown> = {};
		const view: Record<string, unknown> = {};
		view.setIncludeFolders = () => view;
		view.setSelectFolderEnabled = () => view;
		view.setMimeTypes = (m: string) => ((seen.mime = m), view);
		class PickerBuilder {
			cb: (d: Record<string, unknown>) => void = () => {};
			addView() {
				return this;
			}
			setOAuthToken(t: string) {
				seen.token = t;
				return this;
			}
			setDeveloperKey(k: string) {
				seen.key = k;
				return this;
			}
			setAppId(a: string) {
				seen.appId = a;
				return this;
			}
			setTitle() {
				return this;
			}
			setCallback(cb: (d: Record<string, unknown>) => void) {
				this.cb = cb;
				return this;
			}
			build() {
				return { setVisible: () => this.cb(response) };
			}
		}
		const api = {
			picker: {
				Action: { PICKED: 'picked', CANCEL: 'cancel' },
				ViewId: { FOLDERS: 'FOLDERS' },
				Response: { ACTION: 'action', DOCUMENTS: 'docs' },
				Document: { ID: 'id', NAME: 'name' },
				DocsView: function () {
					return view;
				} as never,
				PickerBuilder: PickerBuilder as never
			}
		};
		return { api, seen };
	}

	it('returns the chosen folder', async () => {
		const { api, seen } = fakeApi({ action: 'picked', docs: [{ id: 'f1', name: 'Spanish' }] });
		const got = await pickFolder('tok', { apiKey: 'k', appId: '123' }, async () => api);
		expect(got).toEqual({ id: 'f1', name: 'Spanish' });
		expect(seen).toMatchObject({ token: 'tok', key: 'k', appId: '123' });
		expect(seen.mime).toBe('application/vnd.google-apps.folder');
	});

	it('returns null on cancel', async () => {
		const { api } = fakeApi({ action: 'cancel' });
		expect(await pickFolder('tok', { apiKey: 'k', appId: '1' }, async () => api)).toBeNull();
	});
});
