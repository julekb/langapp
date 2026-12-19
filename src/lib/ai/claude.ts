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
	return new AiError('unknown', undefined, e);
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
	schema?: CompleteOptions['schema']
): Promise<string> {
	let res;
	try {
		res = await client.messages.create({
			model,
			max_tokens: maxTokens,
			...(system ? { system } : {}),
			messages,
			...(schema
				? // The helper returns a plain `{ type: 'json_schema', schema }` format object.
					{ output_config: { format: jsonSchemaOutputFormat(schema as never) } }
				: {})
		});
	} catch (e) {
		throw mapError(e);
	}
	if (res.stop_reason === 'refusal') throw new AiError('refusal');
	if (res.stop_reason === 'max_tokens') throw new AiError('too-long');
	return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
}

export function createClaudeProvider({ apiKey, modelFor }: ClaudeProviderOptions): AiProvider {
	const client = createClient(apiKey);
	return {
		async complete<T = string>({ task, system, messages, schema }: CompleteOptions): Promise<T> {
			const text = await send(client, modelFor(task), MAX_TOKENS, system, messages, schema);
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

/** Tiny request to check a key. Resolves when the key works; throws `AiError` otherwise. */
export async function pingClaude(apiKey: string, model: AiModel): Promise<void> {
	const client = createClient(apiKey);
	await send(client, model, 16, undefined, [{ role: 'user', content: 'Hi' }]);
}
