import { describe, logWarn } from '../debug/log';

export type AiErrorCode =
	| 'no-key'
	| 'invalid-key'
	| 'rate-limited'
	| 'offline'
	| 'refusal'
	| 'too-long'
	| 'bad-output'
	| 'unknown';

const MESSAGES: Record<AiErrorCode, string> = {
	'no-key': 'Add your Claude API key in Settings first',
	'invalid-key': 'API key not valid',
	'rate-limited': 'Rate limited, try again',
	offline: 'Offline',
	refusal: 'Claude declined to answer this',
	'too-long': 'The answer was too long, try with less text',
	'bad-output': 'Claude sent an answer the app could not read, try again',
	unknown: 'Something went wrong with the AI request'
};

/** Typed AI failure. `message` is plain text that is safe to show the user. */
export class AiError extends Error {
	readonly code: AiErrorCode;
	readonly cause?: unknown;

	constructor(code: AiErrorCode, message?: string, cause?: unknown) {
		super(message ?? MESSAGES[code]);
		this.name = 'AiError';
		this.code = code;
		this.cause = cause;
		logWarn(
			'ai',
			`${code}: ${this.message}${cause !== undefined ? ` (cause: ${describe(cause)})` : ''}`
		);
	}
}

export const isAiError = (e: unknown): e is AiError => e instanceof AiError;
