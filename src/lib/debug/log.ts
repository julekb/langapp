/**
 * Debug log: a small ring buffer of app events kept in localStorage, so the user can copy it
 * and share it when something goes wrong. No imports, so any module can log without cycles.
 */

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
	/** Epoch ms. */
	t: number;
	level: LogLevel;
	/** Short area name, e.g. "sync", "google", "ai", "speech", "db", "app". */
	area: string;
	message: string;
}

export const LOG_STORAGE_KEY = 'langapp.debugLog';
export const MAX_ENTRIES = 400;
const MAX_MESSAGE = 600;

let entries: LogEntry[] | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

function load(): LogEntry[] {
	if (entries) return entries;
	entries = [];
	try {
		const raw = storage()?.getItem(LOG_STORAGE_KEY);
		const parsed: unknown = raw ? JSON.parse(raw) : [];
		if (Array.isArray(parsed)) entries = parsed.slice(-MAX_ENTRIES) as LogEntry[];
	} catch {
		// Corrupt log: start over.
	}
	return entries;
}

/** Write the log to storage now. */
export function flushLog(): void {
	if (saveTimer) clearTimeout(saveTimer);
	saveTimer = null;
	try {
		storage()?.setItem(LOG_STORAGE_KEY, JSON.stringify(load()));
	} catch {
		// Storage full or blocked: keep the in-memory log.
	}
}

function scheduleSave() {
	if (saveTimer || !storage()) return;
	saveTimer = setTimeout(flushLog, 300);
}

/** Hide secrets: Claude API keys, Google tokens, bearer headers, emails. */
export function redact(text: string): string {
	return text
		.replace(/sk-ant-[\w-]+/g, 'sk-ant-***')
		.replace(/ya29\.[\w.-]+/g, 'ya29.***')
		.replace(/(Bearer\s+)[\w.~+/-]+=*/gi, '$1***')
		.replace(/((?:access_token|api[_-]?key|token)["']?\s*[:=]\s*["']?)[^"'&\s,}]+/gi, '$1***')
		.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '***@***');
}

/** Turn anything thrown or logged into one line of text. */
export function describe(value: unknown): string {
	if (value instanceof Error) {
		let s = `${value.name}: ${value.message}`;
		const extra = value as Error & { kind?: unknown; code?: unknown; status?: unknown };
		const tags = [extra.kind, extra.code, extra.status].filter((x) => x !== undefined);
		if (tags.length) s += ` [${tags.join(', ')}]`;
		if (value.cause !== undefined && value.cause !== value)
			s += ` (cause: ${describe(value.cause)})`;
		return s;
	}
	if (typeof value === 'string') return value;
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
}

/** Add one entry. Never throws. */
export function log(level: LogLevel, area: string, ...parts: unknown[]): void {
	try {
		let message = redact(parts.map(describe).join(' '));
		if (message.length > MAX_MESSAGE) message = message.slice(0, MAX_MESSAGE) + '…';
		const list = load();
		list.push({ t: Date.now(), level, area, message });
		if (list.length > MAX_ENTRIES) list.splice(0, list.length - MAX_ENTRIES);
		// Errors are saved right away so they survive a crash or reload.
		if (level === 'info') scheduleSave();
		else flushLog();
		for (const l of listeners) l();
	} catch {
		// Logging must never break the app.
	}
}

export const logInfo = (area: string, ...parts: unknown[]) => log('info', area, ...parts);
export const logWarn = (area: string, ...parts: unknown[]) => log('warn', area, ...parts);
export const logError = (area: string, ...parts: unknown[]) => log('error', area, ...parts);

export function getLog(): readonly LogEntry[] {
	return load();
}

export function clearLog(): void {
	entries = [];
	flushLog();
	for (const l of listeners) l();
}

export function onLogChange(fn: () => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

export interface LogContext {
	version: string;
	userAgent?: string;
	url?: string;
	extra?: Record<string, string>;
}

/** Plain text report: a header about the device, then one line per entry. */
export function formatLog(ctx: LogContext, list: readonly LogEntry[] = getLog()): string {
	const lines = [
		'langapp debug log',
		`Version: ${ctx.version}`,
		`Created: ${new Date().toISOString()}`
	];
	if (ctx.userAgent) lines.push(`Browser: ${ctx.userAgent}`);
	if (ctx.url) lines.push(`Page: ${redact(ctx.url)}`);
	for (const [k, v] of Object.entries(ctx.extra ?? {})) lines.push(`${k}: ${redact(v)}`);
	lines.push(`Entries: ${list.length}`, '');
	for (const e of list) {
		lines.push(
			`${new Date(e.t).toISOString()} ${e.level.toUpperCase().padEnd(5)} [${e.area}] ${e.message}`
		);
	}
	return lines.join('\n');
}

let installed = false;

/**
 * Catch uncaught errors, unhandled promise rejections and console warnings/errors.
 * Call once in the browser.
 */
export function installGlobalLogging(): void {
	if (installed || typeof window === 'undefined') return;
	installed = true;
	window.addEventListener('error', (e) => {
		const where = e.filename ? ` at ${e.filename}:${e.lineno}:${e.colno}` : '';
		logError('app', `Uncaught: ${e.error ? describe(e.error) : e.message}${where}`);
	});
	window.addEventListener('unhandledrejection', (e) => {
		logError('app', 'Unhandled rejection:', e.reason);
	});
	for (const level of ['warn', 'error'] as const) {
		const original = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			log(level, 'console', ...args);
			original(...args);
		};
	}
	window.addEventListener('online', () => logInfo('net', 'Online'));
	window.addEventListener('offline', () => logWarn('net', 'Offline'));
	document.addEventListener('visibilitychange', () => {
		logInfo('app', `Visibility: ${document.visibilityState}`);
		if (document.visibilityState === 'hidden') flushLog();
	});
	window.addEventListener('pagehide', flushLog);
	logInfo('app', 'App started');
}
