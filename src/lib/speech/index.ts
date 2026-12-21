export { compareSpeech, tokenize, type CompareResult, type WordMatch } from './compare';
export { findVoice, loadVoices, pickVoice, speak, stopSpeaking } from './synthesis';
export { listenOnce, recognitionSupported, type Listener, type ListenOptions } from './recognition';
export {
	listen,
	makeListen,
	type ListenFn,
	type ListenHandle,
	type ListenOpts,
	type ListenOutcome
} from './listen';
export { speakText, splitSentences, type SpeakTextOptions } from './speak-text';
export { wakeLock, type WakeLock } from './wake-lock';
export {
	createHandsFree,
	type HandsFree,
	type HandsFreeDeps,
	type HandsFreeState
} from './hands-free';
export { describeSpeechError } from './errors';
export { audioSessionSupported, unlockAudio } from './audio-session';
export { checkMic, describeMicCheck, type MicCheck } from './mic-check';
