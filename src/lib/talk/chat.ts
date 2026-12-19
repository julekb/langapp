/** Chat operations for the Talk tab: topic material, start, send and stream. */
import { getAiProvider, type AiMessage } from '#lib/ai/index.js';
import { getRepos, type Conversation, type ConversationMessage } from '#lib/db/index.js';
import { formatClassDate } from '#lib/notes/index.js';
import { readSettings } from '#lib/settings/index.js';
import {
	START_MESSAGE,
	TOPIC_LABELS,
	buildTutorSystem,
	isTopicKind,
	type TopicKind,
	type TopicMaterial
} from './prompts.js';

const MAX_WORDS = 20;
export const NOTE_REF_PREFIX = 'note:';

export interface TopicChoice {
	kind: TopicKind;
	/** Grammar: topic id. Vocab: `note:<id>` or empty for due words. Custom: the text. */
	ref?: string | null;
}

type Repos = Awaited<ReturnType<typeof getRepos>>;
type Word = { front: string; back: string };

/** Cards due now, or lapsed ones for the check-in. */
async function dueWords(repos: Repos, now: number, lapsedFirst = false): Promise<Word[]> {
	const states = await repos.cardState.listDue(now);
	const ordered = lapsedFirst ? [...states].sort((a, b) => b.lapses - a.lapses) : states;
	const found = await Promise.all(
		ordered.slice(0, MAX_WORDS).map((s) => repos.cards.get(s.card_id))
	);
	return found.filter((c) => c && !c.deleted_at).map((c) => ({ front: c!.front, back: c!.back }));
}

async function noteWords(repos: Repos, noteId: string): Promise<{ words: Word[]; label: string }> {
	const note = await repos.notes.get(noteId);
	if (!note) return { words: [], label: '' };
	const sources = new Set([note.title]);
	if (note.class_date !== null) sources.add(formatClassDate(note.class_date));
	const cards = await repos.cards.list({ tag: 'notes' });
	const words = cards
		.filter((c) => sources.has(c.source))
		.slice(0, MAX_WORDS)
		.map((c) => ({ front: c.front, back: c.back }));
	return { words, label: note.title };
}

/** Loads the material for a topic from the stores. Throws a plain Error when it is missing. */
export async function loadTopicMaterial(
	choice: TopicChoice,
	now = Date.now()
): Promise<TopicMaterial> {
	const repos = await getRepos();
	switch (choice.kind) {
		case 'vocab': {
			if (choice.ref?.startsWith(NOTE_REF_PREFIX)) {
				const { words, label } = await noteWords(repos, choice.ref.slice(NOTE_REF_PREFIX.length));
				return { kind: 'vocab', words, label };
			}
			return { kind: 'vocab', words: await dueWords(repos, now), label: 'due today' };
		}
		case 'grammar': {
			const t = choice.ref ? (await repos.topics.list()).find((x) => x.id === choice.ref) : null;
			if (!t || t.deleted_at) throw new Error('That topic no longer exists');
			return { kind: 'grammar', name: t.name, summary: t.summary, examples: t.examples };
		}
		case 'last_class': {
			const note = choice.ref ? await repos.notes.get(choice.ref) : await repos.notes.latest();
			if (!note) throw new Error('No notes yet. Import your class notes first.');
			const topics = await repos.topics.listByNote(note.id);
			return {
				kind: 'last_class',
				title: note.title,
				text: note.text,
				topics: topics.map((t) => (t.summary ? `${t.name} (${t.summary})` : t.name))
			};
		}
		case 'checkin':
			// Placeholder material: C7 replaces it with reviews, topics and writing mistakes.
			return { kind: 'checkin', words: await dueWords(repos, now, true) };
		case 'custom': {
			const text = choice.ref?.trim();
			if (!text) throw new Error('Write what you want to practice');
			return { kind: 'custom', text };
		}
	}
}

function titleFor(choice: TopicChoice, material: TopicMaterial): string {
	switch (material.kind) {
		case 'grammar':
			return `Grammar: ${material.name}`;
		case 'last_class':
			return `Last class: ${material.title}`;
		case 'custom':
			return material.text.length > 40 ? `${material.text.slice(0, 40)}...` : material.text;
		case 'vocab':
			return material.label && material.label !== 'due today'
				? `Vocab: ${material.label}`
				: 'Vocab: due words';
		default:
			return TOPIC_LABELS[choice.kind];
	}
}

/** Creates the conversation (nothing is sent yet). */
export async function startConversation(choice: TopicChoice): Promise<Conversation> {
	const material = await loadTopicMaterial(choice);
	const repos = await getRepos();
	let ref = choice.kind === 'custom' ? (choice.ref?.trim() ?? null) : (choice.ref ?? null);
	// Pin "last class" to the note it was started with.
	if (choice.kind === 'last_class' && !ref) ref = (await repos.notes.latest())?.id ?? null;
	return repos.conversations.create({
		topic_kind: choice.kind,
		topic_ref: ref,
		title: titleFor(choice, material)
	});
}

/** Messages for the API: always starts with a user turn (the hidden start message if needed). */
export function toApiMessages(saved: Pick<ConversationMessage, 'role' | 'content'>[]): AiMessage[] {
	const out: AiMessage[] = saved.map((m) => ({ role: m.role, content: m.content }));
	if (out.length === 0 || out[0].role !== 'user')
		out.unshift({ role: 'user', content: START_MESSAGE });
	return out;
}

/**
 * Streams the tutor's reply to the saved history, calling `onDelta` with the text so far.
 * Aborting `signal` keeps the partial reply and saves it. Errors are thrown after saving any partial text.
 */
export async function streamReply(
	conversationId: string,
	onDelta: (textSoFar: string) => void,
	signal?: AbortSignal
): Promise<ConversationMessage | null> {
	const repos = await getRepos();
	const conv = await repos.conversations.get(conversationId);
	if (!conv) throw new Error('Conversation not found');
	if (!isTopicKind(conv.topic_kind)) throw new Error('Unknown topic');
	const [settings, material] = await Promise.all([
		readSettings(repos),
		loadTopicMaterial({ kind: conv.topic_kind, ref: conv.topic_ref })
	]);
	const ai = await getAiProvider(repos);
	const system = buildTutorSystem({
		language: settings.language,
		nativeLanguage: settings.nativeLanguage,
		level: settings.level,
		topic: material
	});
	let text = '';
	const save = async () =>
		text.trim()
			? repos.conversations.appendMessage(conversationId, { role: 'assistant', content: text })
			: null;
	try {
		for await (const delta of ai.stream({
			task: conv.topic_kind === 'checkin' ? 'checkIn' : 'conversation',
			system,
			messages: toApiMessages(conv.messages),
			signal
		})) {
			text += delta;
			onDelta(text);
		}
	} catch (e) {
		await save();
		throw e;
	}
	return save();
}

/** Saves the learner's message. Call `streamReply` next. */
export async function sendUserMessage(
	conversationId: string,
	content: string,
	via: 'text' | 'voice' = 'text'
): Promise<ConversationMessage> {
	const { conversations } = await getRepos();
	return conversations.appendMessage(conversationId, {
		role: 'user',
		content: content.trim(),
		via
	});
}
