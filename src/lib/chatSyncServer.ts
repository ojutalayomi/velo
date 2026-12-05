import { ObjectId } from "mongodb";

import { changedSinceFilter } from "@/lib/chatSync";
import type { MongoDBClient } from "@/lib/mongodb";

/**
 * Mongo filter for the messages `GET /api/chats` should return.
 *
 * Without `since` it is just `visibleToUser`. With `since`, it is narrowed to messages changed
 * after that moment: new, deleted (the placeholder row), reacted to, or read. Read receipts live in
 * their own collection, so the ones read since are looked up first and their messages included.
 */
export async function buildMessageFilter(
  db: MongoDBClient,
  visibleToUser: Record<string, unknown>,
  chatIds: string[],
  since: string | null
): Promise<Record<string, unknown>> {
  if (!since) return visibleToUser;

  const readSince = await db
    .readReceipts()
    .find({ chatId: { $in: chatIds }, readAt: { $gt: since } }, { projection: { messageId: 1 } })
    .toArray();
  const readIds = [...new Set(readSince.map((r) => r.messageId))]
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));

  return { $and: [visibleToUser, changedSinceFilter(since, readIds)] };
}

/**
 * The ids of chats' newest messages that are not among `messages`. A full load returns only the
 * newest messages across every chat, so a chat that has been quiet for a while would otherwise
 * arrive with no message to preview ("Message not found" on the chat list).
 */
export function missingLastMessageIds(
  chats: Array<{ lastMessageId?: string | null }>,
  messages: Array<{ _id?: unknown }>
): ObjectId[] {
  const have = new Set(messages.map((m) => String(m._id)));
  const missing = new Set<string>();
  for (const chat of chats) {
    const id = chat.lastMessageId;
    if (typeof id === "string" && id !== "" && !have.has(id) && ObjectId.isValid(id)) missing.add(id);
  }
  return [...missing].map((id) => new ObjectId(id));
}

/** Loads those newest messages, still only if they are visible to the caller. */
export async function loadMissingLastMessages<T extends { _id?: unknown }>(
  db: MongoDBClient,
  visibleToUser: Record<string, unknown>,
  chats: Array<{ lastMessageId?: string | null }>,
  messages: T[]
): Promise<T[]> {
  const ids = missingLastMessageIds(chats, messages);
  if (ids.length === 0) return [];
  return (await db
    .chatMessages()
    .find({ $and: [visibleToUser, { _id: { $in: ids } }] })
    .toArray()) as unknown as T[];
}
