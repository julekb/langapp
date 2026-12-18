import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('web manifest', () => {
	const manifest = JSON.parse(readFileSync('static/manifest.webmanifest', 'utf8')) as {
		display: string;
		theme_color: string;
		icons: { sizes: string }[];
	};

	it('is installable', () => {
		expect(manifest.display).toBe('standalone');
		expect(manifest.theme_color).toBe('#ffffff');
		expect(manifest.icons.map((i) => i.sizes)).toEqual(
			expect.arrayContaining(['192x192', '512x512'])
		);
	});
});
