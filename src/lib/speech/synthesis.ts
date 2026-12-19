/** Text-to-speech through the browser's speechSynthesis. */
import { markOutputEnded } from './audio-gap';
import { audioForSpeaking, audioSpeakingDone } from './audio-session';

function synth(): SpeechSynthesis | null {
	return typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
}

const primary = (lang: string) => lang.split(/[-_]/)[0].toLowerCase();
const same = (a: string, b: string) => a.replace('_', '-').toLowerCase() === b.toLowerCase();

/** Pick the best voice: exact language local, exact any, same-language local, same-language any. */
export function pickVoice(
	voices: SpeechSynthesisVoice[],
	lang: string
): SpeechSynthesisVoice | null {
	const exact = voices.filter((v) => same(v.lang, lang));
	const related = voices.filter((v) => primary(v.lang) === primary(lang));
	return (
		exact.find((v) => v.localService) ??
		exact[0] ??
		related.find((v) => v.localService) ??
		related[0] ??
		null
	);
}

/** Voices load late in some browsers; resolve with whatever is there after a short wait. */
export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
	const s = synth();
	if (!s) return Promise.resolve([]);
	const now = s.getVoices();
	if (now.length) return Promise.resolve(now);
	return new Promise((resolve) => {
		const finish = () => {
			s.removeEventListener('voiceschanged', finish);
			clearTimeout(timer);
			resolve(s.getVoices());
		};
		const timer = setTimeout(finish, timeoutMs);
		s.addEventListener('voiceschanged', finish);
	});
}

/** A voice for `lang`, or null when the browser has none (then hide Listen). */
export async function findVoice(lang: string): Promise<SpeechSynthesisVoice | null> {
	return pickVoice(await loadVoices(), lang);
}

export function speak(text: string, voice: SpeechSynthesisVoice, onEnd?: () => void): void {
	const s = synth();
	if (!s) return;
	audioForSpeaking();
	s.cancel();
	const u = new SpeechSynthesisUtterance(text);
	u.voice = voice;
	u.lang = voice.lang;
	u.onend = () => {
		markOutputEnded();
		audioSpeakingDone();
		onEnd?.();
	};
	u.onerror = () => {
		markOutputEnded();
		audioSpeakingDone();
		onEnd?.();
	};
	s.speak(u);
}

export function stopSpeaking(): void {
	synth()?.cancel();
	markOutputEnded();
	audioSpeakingDone();
}
