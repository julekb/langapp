import type { SqlParams, StorageMode } from './types';

/** Messages between the main thread and the database worker. */
export type WorkerRequest = { id: number } & (
	| { op: 'openMain'; persist?: boolean }
	| { op: 'openBytes'; bytes: Uint8Array }
	| { op: 'all'; handle: number; sql: string; params: SqlParams }
	| { op: 'run'; handle: number; sql: string; params: SqlParams }
	| { op: 'exec'; handle: number; sql: string }
	| { op: 'export'; handle: number }
	| { op: 'close'; handle: number }
);

export type WorkerResponse =
	{ id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };

export interface OpenMainResult {
	handle: number;
	mode: StorageMode;
	fallbackReason?: string;
}
