import { beforeEach, describe as group, expect, it } from 'vitest';
import {
	clearLog,
	describe,
	formatLog,
	getLog,
	logError,
	logInfo,
	MAX_ENTRIES,
	redact
} from './log';
import { AiError } from '../ai/errors';
import { GoogleError } from '../google/errors';

beforeEach(() => clearLog());

group('debug log', () => {
	it('records entries in order', () => {
		logInfo('sync', 'started');
		logError('db', new Error('boom'));
		const log = getLog();
		expect(log.map((e) => [e.level, e.area, e.message])).toEqual([
			['info', 'sync', 'started'],
			['error', 'db', 'Error: boom']
		]);
	});

	it('keeps only the newest entries', () => {
		for (let i = 0; i < MAX_ENTRIES + 10; i++) logInfo('t', String(i));
		expect(getLog()).toHaveLength(MAX_ENTRIES);
		expect(getLog()[0].message).toBe('10');
	});

	it('hides keys, tokens and emails', () => {
		const out = redact(
			'key sk-ant-api03-abc_DEF-123 tok ya29.a0AfH6 Authorization: Bearer abc.def me@x.com access_token=zzz'
		);
		expect(out).not.toMatch(/abc_DEF|a0AfH6|abc\.def|me@x|zzz/);
	});

	it('describes typed errors with their kind and cause', () => {
		expect(describe(new GoogleError('http', 'Drive request failed (500)', 500))).toBe(
			'GoogleError: Drive request failed (500) [http, 500]'
		);
	});

	it('logs typed errors when they are created', () => {
		new GoogleError('offline', 'Network error');
		new AiError('invalid-key');
		expect(getLog().map((e) => e.area)).toEqual(['google', 'ai']);
	});

	it('formats a shareable report', () => {
		logInfo('nav', '/review');
		const text = formatLog({ version: '1.2.3', userAgent: 'UA', extra: { Google: 'connected' } });
		expect(text).toContain('Version: 1.2.3');
		expect(text).toContain('Google: connected');
		expect(text).toMatch(/INFO {2}\[nav\] \/review/);
	});
});
