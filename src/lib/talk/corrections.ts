/**
 * Corrections inside a tutor reply. The tutor starts a reply with one line per mistake,
 * `[[wrong => right]]`, and then the reply itself. Replies are stored as received; split them
 * before showing, speaking or summarising. Pure.
 */

export interface Correction {
	wrong: string;
	right: string;
}

export interface SplitReply {
	corrections: Correction[];
	/** The reply without any marks. */
	text: string;
}

/** An unclosed mark longer than this is taken for a reply whose mark was never closed. */
const MAX_MARK = 120;
const ARROW = /\s*(?:=>|->|→)\s*/;

const clean = (s: string) => s.replace(/^[\s"“«[]+|[\s"”»\]]+$/g, '');

function parseMark(body: string): Correction | null {
	const parts = body.split(ARROW).map(clean);
	if (parts.length !== 2) return null;
	const [wrong, right] = parts;
	return wrong && right && wrong !== right ? { wrong, right } : null;
}

/**
 * Splits a reply into its corrections and its text. Also takes the text so far of a reply that is
 * still arriving (`streaming`): a mark that is not complete yet is left out of both.
 */
export function splitReply(raw: string, streaming = false): SplitReply {
	const corrections: Correction[] = [];
	const add = (body: string) => {
		const c = parseMark(body);
		if (c) corrections.push(c);
	};
	// The first half of an opening `[[` can be all that has arrived.
	const reply = raw.replace(/(^|[^[])\[$/, '$1');
	if (!/\[\[|\]\]/.test(reply)) return { corrections, text: reply };

	const text = reply
		// A mark ends at `]]`, or at the end of its line when the tutor forgot to close it.
		.replace(/\[\[(.*?)(\]\]+|\n|$)/g, (_, body: string, end: string) => {
			if (end) {
				add(body);
				return end === '\n' ? '\n' : '';
			}
			if (streaming) return '';
			// Never closed: stopped halfway, or the reply follows on the same line.
			const close = body.indexOf(']');
			if (close >= 0) {
				add(body.slice(0, close));
				return body.slice(close + 1);
			}
			return body.length > MAX_MARK ? body.split(ARROW).join(' ') : '';
		})
		.replace(/\[\[|\]\]/g, '')
		.replace(/[ \t]{2,}/g, ' ')
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	return { corrections, text };
}
