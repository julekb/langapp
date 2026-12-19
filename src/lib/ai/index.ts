/**
 * AI. UI and other modules import from here only (never the SDK):
 *
 *   const ai = await getAiProvider();
 *   const out = await ai.complete<MyShape>({ task: 'notesImport', system, messages, schema });
 */
import { getRepos } from '../db';
import type { Repos } from '../db/repos';
import { pingClaude, createClaudeProvider } from './claude';
import { AiError, isAiError } from './errors';
import { cleanApiKey, getApiKey } from './key';
import { getModels } from './models';
import { TEST_MODEL, type AiProvider } from './types';

export * from './types';
export { trimHistory } from './claude';
export { AiError, isAiError, type AiErrorCode } from './errors';
export { validateJson } from './validate';
export { cleanApiKey, getApiKey, setApiKey, removeApiKey, API_KEY_META_KEY } from './key';
export {
	getModel,
	getModels,
	setModel,
	getProviderName,
	setProviderName,
	modelSettingKey,
	isAiModel,
	PROVIDER_SETTING_KEY
} from './models';

declare global {
	interface Window {
		/** E2E hook: a fake `AiProvider`. Only honoured in dev or `VITE_E2E=1` builds. */
		__langappFakeAi?: AiProvider;
	}
}

let override: AiProvider | null = null;

/** Replaces the provider for unit tests. Pass null to restore the real one. */
export function setAiProviderForTests(provider: AiProvider | null): void {
	override = provider;
}

const hookAllowed = () => import.meta.env.DEV || import.meta.env.VITE_E2E === '1';

/**
 * The provider for the saved key and model choices. Throws `AiError('no-key')` when no key is saved.
 * A fake set with `setAiProviderForTests`, or `window.__langappFakeAi` (dev/e2e builds), wins.
 */
export async function getAiProvider(repos?: Pick<Repos, 'settings' | 'meta'>): Promise<AiProvider> {
	if (override) return override;
	if (typeof window !== 'undefined' && hookAllowed() && window.__langappFakeAi) {
		return window.__langappFakeAi;
	}
	const r = repos ?? (await getRepos());
	const apiKey = await getApiKey(r);
	if (!apiKey) throw new AiError('no-key');
	const models = await getModels(r);
	return createClaudeProvider({ apiKey, modelFor: (task) => models[task] });
}

export type TestKeyResult = { ok: true } | { ok: false; error: AiError };

/** Checks a key with a tiny Haiku call. Never throws. */
export async function testKey(key: string): Promise<TestKeyResult> {
	const trimmed = cleanApiKey(key);
	if (!trimmed) return { ok: false, error: new AiError('no-key') };
	try {
		await pingClaude(trimmed, TEST_MODEL);
		return { ok: true };
	} catch (e) {
		return { ok: false, error: isAiError(e) ? e : new AiError('unknown', undefined, e) };
	}
}
