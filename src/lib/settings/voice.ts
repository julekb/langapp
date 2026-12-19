/**
 * Voice settings: speak replies, speech rate and the hands-free silence timeout.
 * Stored in the synced `settings` table under `voice.<key>`, like the other settings.
 */
import type { Repos } from '../db/repos';

export const SPEECH_RATE_MIN = 0.7;
export const SPEECH_RATE_MAX = 1.3;
/** Silence (ms) before hands-free mode sends what the user said. */
export const SILENCE_MS_CHOICES = [1500, 2000, 3000] as const;
export type SilenceMs = (typeof SILENCE_MS_CHOICES)[number];

export interface VoiceSettings {
	speakReplies: boolean;
	speechRate: number;
	silenceMs: SilenceMs;
}

export type VoiceSettingKey = keyof VoiceSettings;

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
	speakReplies: true,
	speechRate: 1.0,
	silenceMs: 2000
};

const KEY_PREFIX = 'voice.';

/** Returns a valid value for `key`, or the default when `value` is not valid. */
export function sanitizeVoice<K extends VoiceSettingKey>(key: K, value: unknown): VoiceSettings[K] {
	const fallback = DEFAULT_VOICE_SETTINGS[key];
	let clean: unknown = fallback;
	switch (key) {
		case 'speakReplies':
			if (typeof value === 'boolean') clean = value;
			break;
		case 'speechRate':
			if (typeof value === 'number' && Number.isFinite(value)) {
				const clamped = Math.min(SPEECH_RATE_MAX, Math.max(SPEECH_RATE_MIN, value));
				clean = Math.round(clamped * 100) / 100;
			}
			break;
		case 'silenceMs':
			if ((SILENCE_MS_CHOICES as readonly unknown[]).includes(value)) clean = value;
			break;
	}
	return clean as VoiceSettings[K];
}

/** All voice settings, with defaults for anything not stored yet. */
export async function getVoiceSettings(repos: Pick<Repos, 'settings'>): Promise<VoiceSettings> {
	const keys = Object.keys(DEFAULT_VOICE_SETTINGS) as VoiceSettingKey[];
	const values = await Promise.all(keys.map((k) => repos.settings.get<unknown>(KEY_PREFIX + k)));
	const out: Record<string, unknown> = { ...DEFAULT_VOICE_SETTINGS };
	keys.forEach((k, i) => {
		out[k] = sanitizeVoice(k, values[i]);
	});
	return out as unknown as VoiceSettings;
}

/** Validates, saves and returns the stored value of one voice setting. */
export async function setVoiceSetting<K extends VoiceSettingKey>(
	repos: Pick<Repos, 'settings'>,
	key: K,
	value: unknown
): Promise<VoiceSettings[K]> {
	const clean = sanitizeVoice(key, value);
	await repos.settings.set(KEY_PREFIX + key, clean);
	return clean;
}
