/** Claude adapter. The only file that imports the Anthropic SDK. */
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { AiError } from './errors';
import { validateJson } from './validate';
import { MAX_TOKENS, type AiModel, type AiProvider, type CompleteOptions } from './types';

export function mapError(e: unknown): AiError {
	if (e instanceof AiError) return e;
	if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
		return new AiError('invalid-key', undefined, e);
	}
	if (e instanceof Anthropic.RateLimitError) return new AiError('rate-limited', undefined, e);
	if (e instanceof Anthropic.APIConnectionError) return new AiError('offline', undefined, e);
	if (e instanceof Anthropic.APIError && e.status) {
		// Show what the API said (e.g. a 400 or 404), so the cause is visible in the app.
		const detail = apiErrorMessage(e);
		return new AiError(
			'unknown',
			`AI request failed (${e.status})${detail ? `: ${detail}` : ''}`,
			e
		);
	}
	return new AiError('unknown', undefined, e);
}

/** The `error.message` from the API's JSON error body, if there is one. */
function apiErrorMessage(e: InstanceType<typeof Anthropic.APIError>): string | undefined {
	const body = e.error as { error?: { message?: unknown } } | undefined;
	const msg = body?.error?.message;
	return typeof msg === 'string' && msg ? msg : undefined;
}

export interface ClaudeProviderOptions {
	apiKey: string;
	/** Model for each task. */
	modelFor: (task: CompleteOptions['task']) => AiModel;
}

export function createClient(apiKey: string): Anthropic {
	return new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
}

/** Sends one request and returns the text of the reply. Throws `AiError`. */
async function send(
	client: Anthropic,
	model: string,
	maxTokens: number,
	system: string | undefined,
	messages: CompleteOptions['messages'],
	schema?: CompleteOptions['schema'],
	effort?: 'low' | 'medium' | 'high'
): Promise<Anthropic.Message> {
	let res;
	try {
		res = await client.messages.create({
			model,
			max_tokens: maxTokens,
			...(effort ? { output_config: { effort } } : {}),
			...(system ? { system } : {}),
			messages,
			...(schema
				? // The helper returns a plain `{ type: 'json_schema', schema }` format object.
					{
						output_config: {
							...(effort ? { effort } : {}),
							format: jsonSchemaOutputFormat(schema as never)
						}
					}
				: {})
		});
	} catch (e) {
		throw mapError(e);
	}
	return res;
}

/** The text of a reply. Throws `AiError` on a refusal or a cut-off reply. */
function replyText(res: Anthropic.Message): string {
	if (res.stop_reason === 'refusal') throw new AiError('refusal');
	if (res.stop_reason === 'max_tokens') throw new AiError('too-long');
	return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
}

export function createClaudeProvider({ apiKey, modelFor }: ClaudeProviderOptions): AiProvider {
	const client = createClient(apiKey);
	return {
		async complete<T = string>({ task, system, messages, schema }: CompleteOptions): Promise<T> {
			const text = replyText(
				await send(client, modelFor(task), MAX_TOKENS, system, messages, schema)
			);
			if (!schema) return text as T;
			let parsed: unknown;
			try {
				parsed = JSON.parse(text);
			} catch (e) {
				throw new AiError('bad-output', undefined, e);
			}
			return validateJson<T>(parsed, schema);
		}
	};
}

/**
 * Small request to check a key. Resolves when the key works; throws `AiError` otherwise.
 * Current models think by default and thinking counts toward `max_tokens`, so the cap leaves
 * room for it. Any successful reply proves the key works, even one cut off at the cap.
 */
export async function pingClaude(apiKey: string, model: AiModel): Promise<void> {
	const client = createClient(apiKey);
	await send(
		client,
		model,
		PING_MAX_TOKENS,
		undefined,
		[{ role: 'user', content: 'Hi' }],
		undefined,
		'low'
	);
}

export const PING_MAX_TOKENS = 1024;
