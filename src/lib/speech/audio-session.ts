/**
 * iPhone audio routing. After the mic is used, iOS keeps a "record" audio session
 * that can play speech through the quiet earpiece or mute it with the silent switch.
 * Switching to "playback" before speaking sends it to the speaker; "play-and-record"
 * before listening keeps the mic working. Also unlocks audio from a tap.
 */
import { log } from '../debug/log';
import { isIOS } from '../platform/index';

type SessionType = 'auto' | 'playback' | 'play-and-record';
interface AudioSessionLike {
	type: string;
}

function session(): AudioSessionLike | null {
	if (typeof navigator === 'undefined') return null;
	return (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession ?? null;
}

/** Whether the browser lets the app choose how audio is routed (Safari 16.4+). */
export function audioSessionSupported(): boolean {
	return session() !== null;
}

function setType(type: SessionType): void {
	const s = session();
	if (!s || s.type === type) return;
	const before = s.type;
	try {
		s.type = type;
		log('info', 'audio', `session ${before} -> ${s.type}`);
	} catch (e) {
		log('warn', 'audio', `could not set session to ${type}: ${String(e)}`);
	}
}

/** Call before speaking: route to the speaker and ignore the silent switch. */
export function audioForSpeaking(): void {
	setType('playback');
	speaking = true;
	startMediaHold();
}

/** Call when speech ends. */
export function audioSpeakingDone(): void {
	speaking = false;
	stopMediaHold();
}

/**
 * Call before listening: stop any speech output (on iOS the mic stays muted while the tutor
 * talks), then allow the mic.
 */
export function audioForListening(): void {
	const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
	if (synth && (synth.speaking || synth.pending)) {
		log('info', 'audio', 'stopping speech before listening');
		synth.cancel();
	}
	speaking = false;
	stopMediaHold();
	setType('play-and-record');
}

/**
 * iOS plays speechSynthesis through the ringer, so the silent switch mutes it,
 * unless the page is also playing media. A looping silent clip, unlocked in a tap,
 * plays while the tutor talks so the voice is heard in silent mode.
 */
let hold: HTMLAudioElement | null = null;
let holdUnlocked = false;
let speaking = false;

function startMediaHold(): void {
	if (!hold || !holdUnlocked || !hold.paused) return;
	const p = hold.play();
	if (p) p.catch((e) => log('warn', 'audio', `silent-mode clip blocked: ${String(e)}`));
}

function stopMediaHold(): void {
	if (hold && !hold.paused) hold.pause();
}

let ctx: AudioContext | null = null;
let silentUrl: string | null = null;

/** A 0.1s silent WAV, built once. */
function silentWav(): string {
	if (silentUrl) return silentUrl;
	const rate = 8000;
	const samples = rate / 10;
	const buf = new ArrayBuffer(44 + samples);
	const v = new DataView(buf);
	const str = (o: number, s: string) =>
		[...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
	str(0, 'RIFF');
	v.setUint32(4, 36 + samples, true);
	str(8, 'WAVEfmt ');
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true); // PCM
	v.setUint16(22, 1, true); // mono
	v.setUint32(24, rate, true);
	v.setUint32(28, rate, true);
	v.setUint16(32, 1, true);
	v.setUint16(34, 8, true); // 8-bit
	str(36, 'data');
	v.setUint32(40, samples, true);
	for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128); // 8-bit silence
	silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
	return silentUrl;
}

/**
 * Call synchronously inside a tap. Plays a moment of silence so iOS treats the page
 * as a media player, which lets later speech play even with the silent switch on.
 */
export function unlockAudio(): void {
	audioForSpeaking();
	try {
		const AC =
			typeof AudioContext !== 'undefined'
				? AudioContext
				: (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
		if (AC) {
			ctx ??= new AC();
			void ctx.resume();
			const src = ctx.createBufferSource();
			src.buffer = ctx.createBuffer(1, 1, 22050);
			src.connect(ctx.destination);
			src.start(0);
		}
	} catch (e) {
		log('warn', 'audio', `Web Audio unlock failed: ${String(e)}`);
	}
	try {
		// Only iOS needs the silent clip; elsewhere it just races with pause() before listening.
		if (isIOS() && typeof Audio !== 'undefined' && typeof URL.createObjectURL === 'function') {
			if (!hold) {
				hold = new Audio(silentWav());
				hold.loop = true;
				hold.setAttribute('playsinline', '');
			}
			if (hold.paused) {
				const a = hold;
				const p = a.play();
				if (p)
					p.then(
						() => {
							if (!holdUnlocked) log('info', 'audio', 'silent-mode clip unlocked');
							holdUnlocked = true;
							// Only keep playing while the tutor talks.
							if (!speaking) a.pause();
						},
						(e) => log('warn', 'audio', `silent clip blocked: ${String(e)}`)
					);
				else holdUnlocked = true;
			}
		}
	} catch (e) {
		log('warn', 'audio', `silent clip failed: ${String(e)}`);
	}
}
