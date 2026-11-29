import { ObjectId } from "mongodb";

import type { MongoDBClient } from "@/lib/mongodb";

const BATCH = 1000;

export type ChatDeletionCounts = {
  messages: number;
  reactions: number;
  readReceipts: number;
  invites: number;
  settings: number;
  participants: number;
  /** `Files` records removed. */
  files: number;
  /** Stored files whose removal from S3 failed (their records are gone, so they need clearing by hand). */
  filesNotRemoved: number;
};

export type ChatDeletionOptions = {
  /** Deletes stored objects by key. Left out, only the database records are removed. */
  deleteObjects?: (keys: string[]) => Promise<void>;
};

/** The key of an attachment, which a message holds either as the key itself or as an object. */
function attachmentKey(attachment: unknown): string | null {
  if (typeof attachment === "string") return attachment || null;
  if (attachment && typeof attachment === "object" && typeof (attachment as { key?: unknown }).key === "string") {
    return (attachment as { key: string }).key || null;
  }
  return null;
}

/**
 * Removes a chat and everything that belongs to it: its messages, their reactions and read
 * receipts, invite links, per-user settings and the member list. Deleting only the `Chats`
 * document used to leave all of that behind, still readable by the members.
 *
 * The order is deliberate. Everything that hangs off the chat goes first and the chat itself next,
 * while the member list is still there, so a request that fails part way can be repeated by a
 * member. The member list goes last, once nothing else refers to the chat.
 *
 * The files messages attached (each message owns its file: forwarding and sharing to a status make
 * copies) are removed last, after the database is clean, so a failed run never leaves messages
 * pointing at files that are already gone. A file that cannot be removed from storage is counted,
 * not fatal: the chat is gone either way.
 */
export async function deleteChatCompletely(
  db: MongoDBClient,
  chatId: string,
  options: ChatDeletionOptions = {}
): Promise<ChatDeletionCounts> {
  const counts: ChatDeletionCounts = {
    messages: 0, reactions: 0, readReceipts: 0, invites: 0, settings: 0, participants: 0, files: 0, filesNotRemoved: 0,
  };
  const fileKeys = new Set<string>();

  // Reactions point at messages, not at the chat, so their ids are collected a batch at a time.
  let messageIds: string[] = [];
  const flushReactions = async () => {
    if (messageIds.length === 0) return;
    counts.reactions += (await db.chatReactions().deleteMany({ messageId: { $in: messageIds } })).deletedCount;
    messageIds = [];
  };
  const cursor = db.chatMessages().find({ chatId }, { projection: { _id: 1, attachments: 1 } });
  for await (const message of cursor) {
    for (const attachment of (message as { attachments?: unknown[] }).attachments ?? []) {
      const key = attachmentKey(attachment);
      if (key) fileKeys.add(key);
    }
    messageIds.push(String(message._id));
    if (messageIds.length >= BATCH) await flushReactions();
  }
  await flushReactions();

  counts.readReceipts = (await db.readReceipts().deleteMany({ chatId })).deletedCount;
  counts.messages = (await db.chatMessages().deleteMany({ chatId })).deletedCount;
  counts.invites = (await db.chatInvites().deleteMany({ chatId })).deletedCount;
  counts.settings = (await db.chatSettings().deleteMany({ chatId })).deletedCount;

  await db.chats().deleteOne({ _id: new ObjectId(chatId) });

  counts.participants = (await db.chatParticipants().deleteMany({ chatId })).deletedCount;

  const keys = [...fileKeys];
  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    counts.files += (await db.files().deleteMany({ key: { $in: batch } })).deletedCount;
    if (!options.deleteObjects) continue;
    try {
      await options.deleteObjects(batch);
    } catch (error) {
      counts.filesNotRemoved += batch.length;
      console.error(`Chat ${chatId}: could not remove ${batch.length} stored files:`, error);
    }
  }
  return counts;
}
