import { isAiError } from '#lib/ai/index.js';

export interface TalkErrorInfo {
	message: string;
	/** True when the fix is in Settings (no key or invalid key). */
	settings: boolean;
}

/** Plain, user-facing text for a failed chat or start. */
export function describeTalkError(e: unknown): TalkErrorInfo {
	if (isAiError(e)) {
		return { message: e.message, settings: e.code === 'no-key' || e.code === 'invalid-key' };
	}
	return { message: e instanceof Error ? e.message : String(e), settings: false };
}
