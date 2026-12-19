import {
	getRepos,
	type Conversation,
	type ConversationInput,
	type ConversationMessage,
	type ConversationMessageInput,
	type ConversationWithMessages
} from '#lib/db/index.js';

/** Starts a conversation on a topic. */
export async function createConversation(input: ConversationInput): Promise<Conversation> {
	const { conversations } = await getRepos();
	return conversations.create(input);
}

/** Saves one message and returns it. */
export async function appendMessage(
	conversationId: string,
	input: ConversationMessageInput
): Promise<ConversationMessage> {
	const { conversations } = await getRepos();
	return conversations.appendMessage(conversationId, input);
}

/** The conversation with its messages, oldest first; null if missing or deleted. */
export async function getConversation(id: string): Promise<ConversationWithMessages | null> {
	const { conversations } = await getRepos();
	return conversations.get(id);
}

/** Past conversations, newest first. */
export async function listConversations(): Promise<Conversation[]> {
	const { conversations } = await getRepos();
	return conversations.list();
}

export async function renameConversation(id: string, title: string): Promise<void> {
	const { conversations } = await getRepos();
	await conversations.rename(id, title);
}

/** Saves the summary JSON on the conversation. */
export async function finishConversation(id: string, summary: unknown): Promise<void> {
	const { conversations } = await getRepos();
	await conversations.finish(id, summary);
}

/** Deletes the conversation and its messages (synced as a soft delete). */
export async function deleteConversation(id: string): Promise<void> {
	const { conversations } = await getRepos();
	await conversations.softDelete(id);
}
