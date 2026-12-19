import { AiError } from './errors';

type Schema = Record<string, unknown>;

const typeOf = (v: unknown): string =>
	v === null
		? 'null'
		: Array.isArray(v)
			? 'array'
			: typeof v === 'number' && Number.isInteger(v)
				? 'integer'
				: typeof v;

function matchesType(v: unknown, t: string): boolean {
	if (t === 'number') return typeof v === 'number' && Number.isFinite(v);
	if (t === 'integer') return typeOf(v) === 'integer';
	return typeOf(v) === t;
}

/** Returns a description of the first problem, or null when `value` fits `schema`. */
export function findProblem(value: unknown, schema: Schema, path = '$'): string | null {
	if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
		return `${path}: not one of the allowed values`;
	}
	const type = schema.type;
	if (type !== undefined) {
		const types = Array.isArray(type) ? (type as string[]) : [type as string];
		if (!types.some((t) => matchesType(value, t))) {
			return `${path}: expected ${types.join(' or ')}, got ${typeOf(value)}`;
		}
	}
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		const obj = value as Record<string, unknown>;
		for (const key of (schema.required as string[] | undefined) ?? []) {
			if (!(key in obj)) return `${path}: missing "${key}"`;
		}
		const props = (schema.properties as Record<string, Schema> | undefined) ?? {};
		for (const [key, sub] of Object.entries(props)) {
			if (key in obj) {
				const p = findProblem(obj[key], sub, `${path}.${key}`);
				if (p) return p;
			}
		}
	}
	if (Array.isArray(value) && schema.items && typeof schema.items === 'object') {
		for (let i = 0; i < value.length; i++) {
			const p = findProblem(value[i], schema.items as Schema, `${path}[${i}]`);
			if (p) return p;
		}
	}
	return null;
}

/** Checks required keys and types (recursively). Throws `AiError('bad-output')` on mismatch. */
export function validateJson<T>(value: unknown, schema: Schema): T {
	const problem = findProblem(value, schema);
	if (problem) throw new AiError('bad-output', undefined, problem);
	return value as T;
}
