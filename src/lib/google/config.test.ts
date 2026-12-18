import { describe, expect, it } from 'vitest';
import { appIdFromClientId, createGoogleConfig, looksLikeClientId } from './config';

function fakeMeta() {
	const data = new Map<string, string>();
	return {
		get: async (k: string) => data.get(k) ?? null,
		set: async (k: string, v: string) => void data.set(k, v)
	};
}

describe('google config', () => {
	it('is empty until saved, then persists trimmed values', async () => {
		const meta = fakeMeta();
		const a = createGoogleConfig(async () => meta);
		expect(await a.load()).toEqual({ clientId: '', apiKey: '' });
		await a.save({ clientId: ' 1-x.apps.googleusercontent.com ', apiKey: ' k ' });
		expect(a.current).toEqual({ clientId: '1-x.apps.googleusercontent.com', apiKey: 'k' });
		const b = createGoogleConfig(async () => meta);
		expect(await b.load()).toEqual(a.current);
	});

	it('checks the client ID shape and finds the project number', () => {
		const id = '123456789012-abc_def.apps.googleusercontent.com';
		expect(looksLikeClientId(id)).toBe(true);
		expect(looksLikeClientId('hello')).toBe(false);
		expect(appIdFromClientId(id)).toBe('123456789012');
	});
});
