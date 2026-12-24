/**
 * App settings: typed keys, defaults and validation. Values live in the
 * synced `settings` table as JSON, one row per key.
 */
import type { Repos } from '../db/repos';

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type Level = (typeof LEVELS)[number];

/** Language being learned. Spanish only for the MVP. */
export const LANGUAGE_CODES = ['es-ES'] as const;

/** Languages the user can read explanations in. */
export const NATIVE_LANGUAGE_CODES = ['en', 'pl', 'de', 'fr'] as const;

export const NEW_PER_DAY_MIN = 0;
export const NEW_PER_DAY_MAX = 200;
export const RETENTION_MIN = 0.8;
export const RETENTION_MAX = 0.97;

/** Which side of a card Review asks first: the word, its meaning, or a random one per card. */
export const REVIEW_DIRECTIONS = ['front', 'back', 'mixed'] as const;
export type ReviewDirection = (typeof REVIEW_DIRECTIONS)[number];

export interface AppSettings {
	language: string;
	nativeLanguage: string;
	level: Level;
	newPerDay: number;
	retention: number;
	reviewDirection: ReviewDirection;
}

export type SettingKey = keyof AppSettings;

export const DEFAULT_SETTINGS: AppSettings = {
	language: 'es-ES',
	nativeLanguage: 'en',
	level: 'A1',
	newPerDay: 20,
	retention: 0.9,
	reviewDirection: 'front'
};

const isInt = (v: unknown, min: number, max: number): v is number =>
	typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Returns a valid value for `key`, or the default when `value` is not valid. */
export function sanitize<K extends SettingKey>(key: K, value: unknown): AppSettings[K] {
	const fallback = DEFAULT_SETTINGS[key];
	let clean: unknown = fallback;
	switch (key) {
		case 'language':
			if ((LANGUAGE_CODES as readonly unknown[]).includes(value)) clean = value;
			break;
		case 'nativeLanguage':
			if ((NATIVE_LANGUAGE_CODES as readonly unknown[]).includes(value)) clean = value;
			break;
		case 'level':
			if ((LEVELS as readonly unknown[]).includes(value)) clean = value;
			break;
		case 'reviewDirection':
			if ((REVIEW_DIRECTIONS as readonly unknown[]).includes(value)) clean = value;
			break;
		case 'newPerDay':
			if (isInt(value, NEW_PER_DAY_MIN, NEW_PER_DAY_MAX)) clean = value;
			break;
		case 'retention':
			if (typeof value === 'number' && Number.isFinite(value)) {
				const clamped = Math.min(RETENTION_MAX, Math.max(RETENTION_MIN, value));
				clean = Math.round(clamped * 100) / 100;
			}
			break;
	}
	return clean as AppSettings[K];
}

/** All settings, with defaults for anything not stored yet. */
export async function readSettings(repos: Pick<Repos, 'settings'>): Promise<AppSettings> {
	const keys = Object.keys(DEFAULT_SETTINGS) as SettingKey[];
	const values = await Promise.all(keys.map((k) => repos.settings.get<unknown>(k)));
	const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
	keys.forEach((k, i) => {
		out[k] = sanitize(k, values[i]);
	});
	return out as unknown as AppSettings;
}

/** Validates, saves and returns the stored value of one setting. */
export async function writeSetting<K extends SettingKey>(
	repos: Pick<Repos, 'settings'>,
	key: K,
	value: unknown
): Promise<AppSettings[K]> {
	const clean = sanitize(key, value);
	await repos.settings.set(key, clean);
	return clean;
}

export * from './voice';
