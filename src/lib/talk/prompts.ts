/** Tutor system prompt for the Talk tab. Pure: topic material is loaded by `chat.ts`. */

export type TopicKind = 'vocab' | 'grammar' | 'last_class' | 'checkin' | 'custom';
export const TOPIC_KINDS: readonly TopicKind[] = [
	'vocab',
	'grammar',
	'last_class',
	'checkin',
	'custom'
];

export const isTopicKind = (v: unknown): v is TopicKind =>
	(TOPIC_KINDS as readonly unknown[]).includes(v);

export const TOPIC_LABELS: Record<TopicKind, string> = {
	vocab: 'Vocab',
	grammar: 'Grammar',
	last_class: 'Last class',
	checkin: 'Check-in',
	custom: 'Custom'
};

/** Material the tutor works from, one shape per topic kind. */
export type TopicMaterial =
	| { kind: 'vocab'; words: { front: string; back: string }[]; label?: string }
	| {
			kind: 'grammar';
			name: string;
			summary: string;
			examples: string[];
	  }
	| { kind: 'last_class'; title: string; text: string; topics: string[] }
	| {
			kind: 'checkin';
			words: { front: string; back: string }[];
			topics?: string[];
			mistakes?: { wrong: string; right: string }[];
	  }
	| { kind: 'custom'; text: string };

/** Notes longer than this are cut before they go into the prompt. */
export const MAX_NOTE_CHARS = 6000;

const LANGUAGE_NAMES: Record<string, string> = {
	'es-ES': 'Spanish',
	en: 'English',
	pl: 'Polish',
	de: 'German',
	fr: 'French'
};
const languageName = (code: string) => LANGUAGE_NAMES[code] ?? code;

const wordLines = (words: { front: string; back: string }[]) =>
	words.map((w) => `- ${w.front}${w.back ? ` = ${w.back}` : ''}`).join('\n');

function materialText(topic: TopicMaterial): string {
	switch (topic.kind) {
		case 'vocab':
			return topic.words.length
				? `Topic: practise these words${topic.label ? ` (${topic.label})` : ''}. Use them naturally in the conversation and get the learner to use them.\n${wordLines(topic.words)}`
				: 'Topic: practise vocabulary. Pick everyday words suited to the level.';
		case 'grammar':
			return [
				`Topic: grammar point "${topic.name}".`,
				topic.summary ? `Summary: ${topic.summary}` : '',
				topic.examples.length ? `Examples:\n${topic.examples.map((e) => `- ${e}`).join('\n')}` : '',
				'Steer the conversation so the learner has to use this grammar point.'
			]
				.filter(Boolean)
				.join('\n');
		case 'last_class': {
			const text =
				topic.text.length > MAX_NOTE_CHARS
					? `${topic.text.slice(0, MAX_NOTE_CHARS)}...`
					: topic.text;
			return [
				`Topic: the learner's last class, "${topic.title}". Talk about what they learned there.`,
				topic.topics.length ? `Grammar topics from the class: ${topic.topics.join('; ')}` : '',
				`Class notes:\n${text}`
			]
				.filter(Boolean)
				.join('\n');
		}
		case 'checkin':
			return [
				'Topic: a short check-in on what the learner studied recently.',
				'Ask about 5 short questions in total, one at a time, covering the material below (words, grammar topics and mistakes). Make the learner use the material, not just translate it.',
				'After the learner answers the fifth question, give one short sentence of feedback and tell them to tap Finish to see their summary.',
				topic.words.length ? `Words they struggled with recently:\n${wordLines(topic.words)}` : '',
				topic.topics?.length
					? `Recent grammar topics:\n${topic.topics.map((t) => `- ${t}`).join('\n')}`
					: '',
				topic.mistakes?.length
					? `Recent writing mistakes:\n${topic.mistakes.map((m) => `- ${m.wrong} -> ${m.right}`).join('\n')}`
					: '',
				!topic.words.length && !topic.topics?.length && !topic.mistakes?.length
					? 'There is no recent material: ask general everyday questions suited to the level.'
					: ''
			]
				.filter(Boolean)
				.join('\n');
		case 'custom':
			return `Topic chosen by the learner: ${topic.text}`;
	}
}

export function buildTutorSystem(opts: {
	language: string;
	nativeLanguage: string;
	level: string;
	topic: TopicMaterial;
}): string {
	const lang = languageName(opts.language);
	const native = languageName(opts.nativeLanguage);
	return [
		`You are a friendly ${lang} tutor having a spoken-style conversation with a learner whose native language is ${native}. Their level is ${opts.level} (CEFR).`,
		`Speak ${lang} at ${opts.level} level: simple enough for them to follow, slightly challenging.`,
		'Rules:',
		'- Reply in 2 to 4 short sentences. Replies may be read aloud, so no lists, headings or markdown.',
		'- Ask exactly one question at a time and wait for the answer.',
		`- When the learner's last message has real mistakes, begin your reply with one line per mistake, at most 2 lines, exactly in this form: [[wrong => right]]. wrong is the few words they got wrong, as they wrote them; right is the same words in correct ${lang}. The app shows these lines under their message.`,
		'- After those lines, write your normal reply on a new line. Do not correct, repeat or mention the mistakes in it.',
		'- With no real mistake, write no such line. Messages may be spoken, so missing punctuation and capital letters are not mistakes.',
		'- You open the conversation yourself with a short greeting and your first question.',
		'- Stay on the topic below, and never break character.',
		'',
		materialText(opts.topic)
	].join('\n');
}

/** Hidden first user turn that makes the tutor open the conversation. Never saved or shown. */
export const START_MESSAGE = '(start)';
