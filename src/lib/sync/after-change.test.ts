import { afterEach, describe, expect, it, vi } from 'vitest';
import { syncAfterChanges } from './after-change';

afterEach(() => vi.useRealTimers());

function setup(opts: { connected?: boolean; changes?: boolean } = {}) {
	let write: () => void = () => {};
	const engine = {
		busy: false,
		hasLocalChanges: vi.fn(async () => opts.changes ?? true),
		sync: vi.fn(async () => 'synced')
	};
	const state = { connected: opts.connected ?? true };
	const stop = syncAfterChanges({
		onWrite: (fn) => {
			write = fn;
			return () => (write = () => {});
		},
		engine,
		canSync: () => state.connected,
		delayMs: 1000
	});
	return { engine, state, stop, write: () => write() };
}

describe('syncAfterChanges', () => {
	it('syncs once, shortly after a burst of changes', async () => {
		vi.useFakeTimers();
		const t = setup();
		t.write();
		await vi.advanceTimersByTimeAsync(500);
		t.write();
		await vi.advanceTimersByTimeAsync(900);
		expect(t.engine.sync).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(200);
		expect(t.engine.sync).toHaveBeenCalledTimes(1);
	});
	it('skips when there is nothing to upload (the sync wrote it)', async () => {
		vi.useFakeTimers();
		const t = setup({ changes: false });
		t.write();
		await vi.advanceTimersByTimeAsync(1100);
		expect(t.engine.hasLocalChanges).toHaveBeenCalled();
		expect(t.engine.sync).not.toHaveBeenCalled();
	});
	it('waits for a running sync, then checks again', async () => {
		vi.useFakeTimers();
		const t = setup();
		t.engine.busy = true;
		t.write();
		await vi.advanceTimersByTimeAsync(1100);
		expect(t.engine.sync).not.toHaveBeenCalled();
		t.engine.busy = false;
		await vi.advanceTimersByTimeAsync(1100);
		expect(t.engine.sync).toHaveBeenCalledTimes(1);
	});
	it('leaves changes local while Google is not connected', async () => {
		vi.useFakeTimers();
		const t = setup({ connected: false });
		t.write();
		await vi.advanceTimersByTimeAsync(2000);
		expect(t.engine.sync).not.toHaveBeenCalled();
	});
	it('stops watching', async () => {
		vi.useFakeTimers();
		const t = setup();
		t.write();
		t.stop();
		await vi.advanceTimersByTimeAsync(2000);
		expect(t.engine.sync).not.toHaveBeenCalled();
	});
});
