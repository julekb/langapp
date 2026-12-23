/** Provider and model choices, stored in the synced `settings` table. */
import type { Repos } from '../db/repos';
import {
	AI_MODELS,
	AI_PROVIDERS,
	AI_TASKS,
	DEFAULT_MODELS,
	DEFAULT_PROVIDER,
	REPLACED_MODELS,
	type AiModel,
	type AiProviderName,
	type AiTask
} from './types';

export const modelSettingKey = (task: AiTask) => `aiModel.${task}`;
export const PROVIDER_SETTING_KEY = 'aiProvider';

type SettingsRepos = Pick<Repos, 'settings'>;

export const isAiModel = (v: unknown): v is AiModel =>
	(AI_MODELS as readonly unknown[]).includes(v);

/** A known model id, with a replaced id moved to its newer version. Null for anything else. */
function currentModel(v: unknown): AiModel | null {
	if (isAiModel(v)) return v;
	return typeof v === 'string' && Object.hasOwn(REPLACED_MODELS, v) ? REPLACED_MODELS[v] : null;
}

/** The model for `task`; the default when nothing valid is stored. */
export async function getModel(repos: SettingsRepos, task: AiTask): Promise<AiModel> {
	const stored = await repos.settings.get<unknown>(modelSettingKey(task));
	return currentModel(stored) ?? DEFAULT_MODELS[task];
}

/** Models for all tasks. */
export async function getModels(repos: SettingsRepos): Promise<Record<AiTask, AiModel>> {
	const entries = await Promise.all(
		AI_TASKS.map(async (t) => [t, await getModel(repos, t)] as const)
	);
	return Object.fromEntries(entries) as Record<AiTask, AiModel>;
}

/** Validates and saves the model for `task` (an invalid id saves the default). Returns the stored id. */
export async function setModel(
	repos: SettingsRepos,
	task: AiTask,
	model: unknown
): Promise<AiModel> {
	const clean = currentModel(model) ?? DEFAULT_MODELS[task];
	await repos.settings.set(modelSettingKey(task), clean);
	return clean;
}

export async function getProviderName(repos: SettingsRepos): Promise<AiProviderName> {
	const stored = await repos.settings.get<unknown>(PROVIDER_SETTING_KEY);
	return (AI_PROVIDERS as readonly unknown[]).includes(stored)
		? (stored as AiProviderName)
		: DEFAULT_PROVIDER;
}

export async function setProviderName(
	repos: SettingsRepos,
	name: unknown
): Promise<AiProviderName> {
	const clean = (AI_PROVIDERS as readonly unknown[]).includes(name)
		? (name as AiProviderName)
		: DEFAULT_PROVIDER;
	await repos.settings.set(PROVIDER_SETTING_KEY, clean);
	return clean;
}
