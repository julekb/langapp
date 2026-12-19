/** Plain-words messages for speech recognition errors. Returns null for ones not worth showing. */
export function describeSpeechError(code: string): string | null {
	switch (code) {
		case 'aborted':
		case 'no-speech':
			return null;
		case 'not-allowed':
		case 'service-not-allowed':
			return 'Microphone access is blocked. Allow the microphone and speech recognition for this site, then try again.';
		case 'muted':
			return 'iPhone has muted the microphone for this app (an iOS bug). Close the app fully (swipe it away) and open it again.';
		case 'keeps-failing':
			return 'Voice input keeps failing, so hands-free stopped. On iPhone this is an iOS bug: close the app fully (swipe it away) and open it again.';
		case 'audio-capture':
			return 'No microphone was found.';
		case 'network':
			return 'Speech recognition needs an internet connection.';
		case 'unsupported':
			return 'This browser cannot listen. Type your message instead.';
		default:
			return 'Could not hear you. Try again or type your message.';
	}
}
