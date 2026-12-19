/** "From your notes" block on Today. Pure functions, no database or UI code. */
import type { Note, Topic } from '#lib/db/types.js';

export interface NoteBlockTopic {
	id: string;
	name: string;
}

export interface NoteBlock {
	title: string;
	topics: NoteBlockTopic[];
}

/** Query string that preselects a topic on the Write tab: `?topic=<id>`. */
export function writeTopicQuery(topicId: string): string {
	return `?topic=${encodeURIComponent(topicId)}`;
}

/** Query string that preselects a topic on the Talk tab: `?topic=<id>`. */
export function talkTopicQuery(topicId: string): string {
	return `?topic=${encodeURIComponent(topicId)}`;
}

/** Block content for the latest note, or null when there is no note (block hidden). */
export function noteBlock(note: Note | null, topics: Topic[]): NoteBlock | null {
	if (!note) return null;
	return {
		title: note.title.trim() || 'Untitled note',
		topics: topics.map((t) => ({ id: t.id, name: t.name }))
	};
}
