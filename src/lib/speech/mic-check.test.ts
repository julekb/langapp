import { describe, expect, it } from 'vitest';
import { describeMicCheck, peakOf, SILENT_PEAK } from './mic-check';

describe('mic check', () => {
	it('measures the peak around the 128 midpoint', () => {
		expect(peakOf([128, 128, 128])).toBe(0);
		expect(peakOf([128, 192, 64])).toBe(0.5);
		expect(peakOf([128, 128])).toBeLessThan(SILENT_PEAK);
	});

	it('explains a silent mic and a blocked one, not a working one', () => {
		expect(describeMicCheck({ kind: 'ok', peak: 0.2, device: 'Mic' })).toBeNull();
		expect(describeMicCheck({ kind: 'silent', peak: 0, device: 'MacBook Mic' })).toMatch(
			/MacBook Mic.*silence/
		);
		expect(describeMicCheck({ kind: 'error', error: 'NotAllowedError: denied' })).toMatch(
			/blocked/
		);
	});
});
