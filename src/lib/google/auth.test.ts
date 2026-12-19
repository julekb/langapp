import { describe, expect, it, vi } from 'vitest';
import { createGoogleAuth, DOCS_READONLY_SCOPE, DRIVE_FILE_SCOPE, SILENT_TIMEOUT_MS } from './auth';
import { isGoogleError } from './errors';
import type { GisApi, GisTokenClientConfig } from './gis';

function setup({
	connected = false,
	clientId = 'cid',
	needsTap = false,
	saved = null as { token: string; expiresAt: number } | null
} = {}) {
	let stored = saved;
	let config!: GisTokenClientConfig;
	const requests: { prompt?: string }[] = [];
	const revoke = vi.fn();
	/** What the fake Google does on the next request. */
	let reply: (c: GisTokenClientConfig) => void = (c) =>
		c.callback({ access_token: 'tok', expires_in: 3600 });
	const gis: GisApi = {
		accounts: {
			oauth2: {
				initTokenClient(c) {
					config = c;
					return {
						requestAccessToken(o) {
							requests.push({ prompt: o?.prompt });
							queueMicrotask(() => reply(c));
						}
					};
				},
				revoke
			}
		}
	};
	let flag = connected;
	let time = 1_000_000;
	const auth = createGoogleAuth({
		clientId,
		flag: { get: () => flag, set: (v) => void (flag = v) },
		loadGis: async () => gis,
		now: () => time,
		needsTapForToken: () => needsTap,
		tokenStore: { get: () => stored, set: (v) => void (stored = v) }
	});
	return {
		auth,
		requests,
		revoke,
		getConfig: () => config,
		isFlagged: () => flag,
		advance: (ms: number) => void (time += ms),
		setReply: (r: typeof reply) => void (reply = r),
		stored: () => stored
	};
}

describe('google auth', () => {
	it('connects with consent and the drive.appdata scope', async () => {
		const t = setup();
		expect(await t.auth.connect()).toBe('tok');
		expect(t.getConfig().scope).toBe(DRIVE_FILE_SCOPE);
		expect(t.getConfig().client_id).toBe('cid');
		expect(t.requests[0].prompt).toBe('consent');
		expect(t.auth.status).toBe('connected');
		expect(t.isFlagged()).toBe(true);
	});

	it('caches the token and refreshes silently near expiry', async () => {
		const t = setup();
		await t.auth.connect();
		expect(await t.auth.getToken()).toBe('tok');
		expect(t.requests).toHaveLength(1);
		t.advance(3600_000 - 30_000); // inside the 60 s margin
		await t.auth.getToken();
		expect(t.requests).toHaveLength(2);
		expect(t.requests[1].prompt).toBe('none');
	});

	it('refreshToken always asks again, silently', async () => {
		const t = setup();
		await t.auth.connect();
		await t.auth.refreshToken();
		expect(t.requests[1].prompt).toBe('none');
	});

	it('shares one request between concurrent callers', async () => {
		const t = setup({ connected: true });
		await Promise.all([t.auth.getToken(), t.auth.getToken()]);
		expect(t.requests).toHaveLength(1);
	});

	it('restore() tries silent auth only if the user connected before', async () => {
		const never = setup();
		expect(await never.auth.restore()).toBe('disconnected');
		expect(never.requests).toHaveLength(0);

		const before = setup({ connected: true });
		expect(await before.auth.restore()).toBe('connected');
		expect(before.requests[0].prompt).toBe('none');
	});

	it('restore() skips the silent attempt where a tap is needed (iOS)', async () => {
		const t = setup({ connected: true, needsTap: true });
		expect(await t.auth.restore()).toBe('needs-reconnect');
		expect(t.requests).toHaveLength(0);
	});

	it('restore() reuses a saved token that has not expired', async () => {
		const t = setup({
			connected: true,
			needsTap: true,
			saved: { token: 'old', expiresAt: 1_000_000 + 30 * 60_000 }
		});
		expect(await t.auth.restore()).toBe('connected');
		expect(await t.auth.getToken()).toBe('old');
		expect(t.requests).toHaveLength(0);

		const expired = setup({ connected: true, needsTap: true, saved: { token: 'x', expiresAt: 1 } });
		expect(await expired.auth.restore()).toBe('needs-reconnect');
	});

	it('iOS: an expired token pauses sync at once, without a silent attempt', async () => {
		const t = setup({ needsTap: true });
		await t.auth.connect();
		t.advance(3600_000);
		await expect(t.auth.getToken()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
		await expect(t.auth.refreshToken()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
		expect(t.auth.status).toBe('needs-reconnect');
		expect(t.requests).toHaveLength(1);
		// One tap on Reconnect gets a new token.
		expect(await t.auth.connect()).toBe('tok');
		expect(t.auth.status).toBe('connected');
	});

	it('gives up on a silent request Google never answers', async () => {
		vi.useFakeTimers();
		try {
			const t = setup({ connected: true });
			t.setReply(() => {});
			const p = t.auth.getToken();
			const check = expect(p).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
			await vi.advanceTimersByTimeAsync(SILENT_TIMEOUT_MS + 10);
			await check;
			expect(t.auth.status).toBe('needs-reconnect');
		} finally {
			vi.useRealTimers();
		}
	});

	it('saves new tokens', async () => {
		const t = setup({ connected: true });
		await t.auth.restore();
		expect(t.stored()?.token).toBe('tok');
	});

	it('moves to needs-reconnect when silent auth fails', async () => {
		const t = setup({ connected: true });
		t.setReply((c) => c.callback({ error: 'interaction_required' }));
		expect(await t.auth.restore()).toBe('needs-reconnect');
		await expect(t.auth.getToken()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
		// still flagged as connected, so Reconnect can be offered
		expect(t.isFlagged()).toBe(true);
	});

	it('handles popup errors via error_callback', async () => {
		const t = setup();
		t.setReply((c) => c.error_callback?.({ type: 'popup_closed' }));
		await expect(t.auth.connect()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
		expect(t.auth.status).toBe('needs-reconnect');
	});

	it('getToken requires a prior connection', async () => {
		const t = setup();
		await expect(t.auth.getToken()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
		expect(t.requests).toHaveLength(0);
	});

	it('fails clearly without a client ID', async () => {
		const t = setup({ clientId: '' });
		expect(t.auth.configured).toBe(false);
		await expect(t.auth.connect()).rejects.toSatisfy((e) => isGoogleError(e, 'auth-needed'));
	});

	it('reports offline when the script cannot load', async () => {
		const auth = createGoogleAuth({
			clientId: 'cid',
			flag: { get: () => true, set: () => {} },
			loadGis: async () => {
				throw new Error('blocked');
			}
		});
		await expect(auth.connect()).rejects.toSatisfy((e) => isGoogleError(e, 'offline'));
	});

	it('disconnect revokes the token and clears the flag', async () => {
		const t = setup();
		await t.auth.connect();
		await t.auth.disconnect();
		expect(t.revoke).toHaveBeenCalledWith('tok');
		expect(t.isFlagged()).toBe(false);
		expect(t.auth.status).toBe('disconnected');
	});

	it('notifies status listeners', async () => {
		const t = setup();
		const seen: string[] = [];
		t.auth.onStatusChange((s) => seen.push(s));
		await t.auth.connect();
		await t.auth.disconnect();
		expect(seen).toEqual(['connected', 'disconnected']);
	});
});

describe('silent sign-in with a hint', () => {
	it('sends the remembered account with prompt none', async () => {
		const sent: { prompt?: string; login_hint?: string }[] = [];
		const gis = {
			accounts: {
				oauth2: {
					initTokenClient: (c: { callback: (r: object) => void }) => ({
						requestAccessToken: (o: { prompt?: string; login_hint?: string }) => {
							sent.push(o);
							c.callback({ access_token: 'tok', expires_in: 3600 });
						}
					}),
					revoke: () => {}
				}
			}
		};
		let flag = true;
		const auth = createGoogleAuth({
			clientId: 'cid',
			flag: { get: () => flag, set: (v) => void (flag = v) },
			hint: { get: () => 'me@example.com', set: () => {} },
			loadGis: async () => gis as never
		});
		await auth.restore();
		expect(sent[0]).toEqual({ prompt: 'none', login_hint: 'me@example.com' });
		await auth.disconnect();
		await auth.connect();
		expect(sent[1]).toEqual({ prompt: '', login_hint: 'me@example.com' });
	});

	it('goes to needs-reconnect when Google needs interaction', async () => {
		const gis = {
			accounts: {
				oauth2: {
					initTokenClient: (c: { callback: (r: object) => void }) => ({
						requestAccessToken: () => c.callback({ error: 'interaction_required' })
					}),
					revoke: () => {}
				}
			}
		};
		const auth = createGoogleAuth({
			clientId: 'cid',
			flag: { get: () => true, set: () => {} },
			loadGis: async () => gis as never
		});
		expect(await auth.restore()).toBe('needs-reconnect');
	});

	describe('getScopedToken (Doc import)', () => {
		it('asks for the Docs scope, then reuses the token', async () => {
			const t = setup();
			t.setReply((c) =>
				c.callback({
					access_token: 'docs',
					expires_in: 3600,
					scope: `${DRIVE_FILE_SCOPE} ${c.scope}`
				})
			);
			expect(await t.auth.getScopedToken(DOCS_READONLY_SCOPE)).toBe('docs');
			expect(t.getConfig().scope).toBe(DOCS_READONLY_SCOPE);
			expect(t.getConfig().include_granted_scopes).toBe(true);
			expect(await t.auth.getScopedToken(DOCS_READONLY_SCOPE)).toBe('docs');
			expect(t.requests).toHaveLength(1);
		});

		it('rejects when the user unchecked the permission, and shows consent next time', async () => {
			const t = setup();
			t.setReply((c) =>
				c.callback({ access_token: 'x', expires_in: 3600, scope: DRIVE_FILE_SCOPE })
			);
			const err = await t.auth.getScopedToken(DOCS_READONLY_SCOPE).catch((e) => e);
			expect(isGoogleError(err, 'auth-needed')).toBe(true);
			expect(err.message).toMatch(/Reconnect/);
			t.setReply((c) => c.callback({ access_token: 'ok', expires_in: 3600, scope: c.scope }));
			expect(await t.auth.getScopedToken(DOCS_READONLY_SCOPE)).toBe('ok');
			expect(t.requests[1].prompt).toBe('consent');
		});

		it('forgetScope drops the cached token', async () => {
			const t = setup();
			await t.auth.getScopedToken(DOCS_READONLY_SCOPE);
			t.auth.forgetScope(DOCS_READONLY_SCOPE, false);
			await t.auth.getScopedToken(DOCS_READONLY_SCOPE);
			expect(t.requests).toHaveLength(2);
		});
	});
});
