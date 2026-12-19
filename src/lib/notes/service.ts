import { getRepos, type Note, type Topic } from '#lib/db/index.js';
import { createInitialState } from '#lib/srs/index.js';
import { formatClassDate, type ImportedTopic, type ImportedWord } from './import';

export interface ApproveInput {
	title: string;
	text: string;
	/** 'paste' or a Google Doc URL. */
	source: string;
	classDate: number | null;
	words: ImportedWord[];
	topics: ImportedTopic[];
}

/** Saves the note, its cards (with initial state, tag `notes`) and topics. */
export async function approveImport(input: ApproveInput, now = Date.now()): Promise<Note> {
	const { notes, topics, cards, cardState } = await getRepos();
	const title = input.title.trim() || 'Untitled notes';
	const note = await notes.create({
		title,
		text: input.text,
		source: input.source,
		class_date: input.classDate
	});
	const source = input.classDate !== null ? formatClassDate(input.classDate) : title;
	for (const w of input.words) {
		const card = await cards.create({
			front: w.front.trim(),
			back: w.back.trim(),
			part_of_speech: w.part_of_speech,
			example: w.example,
			source,
			tags: ['notes']
		});
		await cardState.save({ card_id: card.id, ...createInitialState(now) });
	}
	if (input.topics.length) {
		await topics.createMany(
			input.topics.map((t) => ({
				name: t.name.trim(),
				summary: t.summary,
				examples: t.examples,
				note_id: note.id
			}))
		);
	}
	return note;
}

export interface NoteRow {
	note: Note;
	topicCount: number;
}

export async function listNoteRows(): Promise<NoteRow[]> {
	const { notes, topics } = await getRepos();
	const [list, allTopics] = await Promise.all([notes.list(), topics.list()]);
	const counts = new Map<string, number>();
	for (const t of allTopics) if (t.note_id) counts.set(t.note_id, (counts.get(t.note_id) ?? 0) + 1);
	return list.map((note) => ({ note, topicCount: counts.get(note.id) ?? 0 }));
}

export async function getNoteWithTopics(
	id: string
): Promise<{ note: Note; topics: Topic[] } | null> {
	const { notes, topics } = await getRepos();
	const note = await notes.get(id);
	return note ? { note, topics: await topics.listByNote(id) } : null;
}
