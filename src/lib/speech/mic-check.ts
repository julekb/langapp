/**
 * Checks whether the microphone actually delivers sound. Speech recognition only says
 * "no-speech" when the mic sends silence (wrong input device, or macOS has not allowed the
 * browser to use the mic), so after a few of those we measure the level ourselves.
 */
import { log } from '../debug/log';

export type MicCheck =
	| { kind: 'ok'; peak: number; device: string }
	| { kind: 'silent'; peak: number; device: string }
	| { kind: 'error'; error: string };

/** Peak level (0..1) below this counts as a silent mic. Room noise is usually well above. */
export const SILENT_PEAK = 0.003;

/** Peak deviation from silence in 8-bit time-domain samples (128 = silence), as 0..1. */
export function peakOf(samples: ArrayLike<number>): number {
	let max = 0;
	for (let i = 0; i < samples.length; i++) max = Math.max(max, Math.abs(samples[i] - 128));
	return max / 128;
}

/** Listens to the default mic for `ms` and reports its loudest moment. Never throws. */
export async function checkMic(ms = 1500): Promise<MicCheck> {
	const md = typeof navigator === 'undefined' ? undefined : navigator.mediaDevices;
	if (!md?.getUserMedia) return { kind: 'error', error: 'unsupported' };
	let stream: MediaStream | null = null;
	let ctx: AudioContext | null = null;
	try {
		stream = await md.getUserMedia({ audio: true });
		const track = stream.getAudioTracks()[0];
		const device = track?.label || 'unknown';
		const settings = track?.getSettings?.() ?? {};
		ctx = new AudioContext();
		await ctx.resume();
		const analyser = ctx.createAnalyser();
		analyser.fftSize = 2048;
		ctx.createMediaStreamSource(stream).connect(analyser);
		const buf = new Uint8Array(analyser.fftSize);
		let peak = 0;
		const end = Date.now() + ms;
		while (Date.now() < end) {
			await new Promise((r) => setTimeout(r, 50));
			analyser.getByteTimeDomainData(buf);
			peak = Math.max(peak, peakOf(buf));
		}
		const kind = peak < SILENT_PEAK ? 'silent' : 'ok';
		log(
			kind === 'ok' ? 'info' : 'warn',
			'mic',
			`check: ${kind}, peak=${peak.toFixed(4)}, device="${device}", muted=${track?.muted}, ` +
				`enabled=${track?.enabled}, ctx=${ctx.state}, settings=${JSON.stringify(settings)}`
		);
		return { kind, peak, device };
	} catch (e) {
		const error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
		log('warn', 'mic', `check failed: ${error}`);
		return { kind: 'error', error };
	} finally {
		stream?.getTracks().forEach((t) => t.stop());
		void ctx?.close();
	}
}

/** What to tell the user after a mic check, or null when the mic seems fine. */
export function describeMicCheck(c: MicCheck): string | null {
	if (c.kind === 'ok') return null;
	if (c.kind === 'silent')
		return (
			`Your microphone ("${c.device}") is sending silence. Check the input device in your ` +
			"computer's sound settings. On a Mac, also allow your browser under System Settings > " +
			'Privacy & Security > Microphone, then restart the browser.'
		);
	if (/NotAllowed|Permission/i.test(c.error))
		return 'Microphone access is blocked. Allow the microphone for this site (and for your browser in your computer settings), then try again.';
	if (/NotFound/i.test(c.error)) return 'No microphone was found.';
	return null;
}
