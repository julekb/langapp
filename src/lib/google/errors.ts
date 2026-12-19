import { logWarn } from '../debug/log';

/** Typed errors for Google sign-in and Drive calls. */
export type GoogleErrorKind =
	| 'offline'
	| 'auth-needed'
	| 'rate-limited'
	| 'not-found'
	| 'no-access'
	| 'no-folder'
	| 'api-disabled'
	| 'http';

export class GoogleError extends Error {
	readonly kind: GoogleErrorKind;
	readonly status?: number;

	constructor(kind: GoogleErrorKind, message: string, status?: number) {
		super(message);
		this.name = 'GoogleError';
		this.kind = kind;
		this.status = status;
		logWarn('google', `${kind}${status ? ` (${status})` : ''}: ${message}`);
	}
}

export const isGoogleError = (e: unknown, kind?: GoogleErrorKind): e is GoogleError =>
	e instanceof GoogleError && (kind === undefined || e.kind === kind);
