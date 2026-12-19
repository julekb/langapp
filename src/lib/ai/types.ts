export const AI_TASKS = ['notesImport', 'writingExercise', 'writingCorrection'] as const;
export type AiTask = (typeof AI_TASKS)[number];

export const AI_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export type AiModel = (typeof AI_MODELS)[number];

export const DEFAULT_MODELS: Record<AiTask, AiModel> = {
	notesImport: 'claude-sonnet-5-5',
	writingExercise: 'claude-haiku-5-5',
	writingCorrection: 'claude-sonnet-5-5'
};

/** The model used by `testKey()`. */
export const TEST_MODEL: AiModel = 'claude-haiku-5-5';

export const AI_PROVIDERS = ['claude'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];
export const DEFAULT_PROVIDER: AiProviderName = 'claude';

export const MAX_TOKENS = 16000;

export interface AiMessage {
	role: 'user' | 'assistant';
	content: string;
}

/** A JSON Schema object (`type: 'object'`). Validated with `validateJson`. */
export type JsonSchema = { type: 'object'; [key: string]: unknown };

export interface CompleteOptions {
	task: AiTask;
	system: string;
	messages: AiMessage[];
	/** When set, the reply is JSON matching this schema and `complete` returns the parsed value. */
	schema?: JsonSchema;
}

export interface AiProvider {
	/** Plain text, or parsed and validated JSON when `schema` is given. */
	complete<T = string>(options: CompleteOptions): Promise<T>;
}
