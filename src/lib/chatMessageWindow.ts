import { ObjectId } from "mongodb";

import { withSenders } from "@/lib/messageSender";
import type { MongoDBClient } from "@/lib/mongodb";
import { signAttachments } from "@/lib/signedChatFiles";
import type { MessageAttributes } from "@/lib/types/type";

/** How many messages are fetched on each side of the one being opened. */
export const WINDOW_SIDE = 25;

/**
 * The messages around one message of a chat, for opening a chat at a search result. The chat list
 * only carries each person's newest messages, so a hit from last year is not in the browser yet.
 * The caller has already checked that the viewer is in the chat. Shaped like the chat list's
 * messages (current sender profiles, reactions, read receipts, signed files; a view once file is
 * never handed out here) so the client can merge them with `appendMessages`.
 * Returns null when the message isn't in that chat.
 */
export async function loadWindowAround(
  db: MongoDBClient,
  chatId: string,
  messageId: string
): Promise<MessageAttributes[] | null> {
  if (!ObjectId.isValid(messageId)) return null;
  const target = await db.chatMessages().findOne({ _id: new ObjectId(messageId), chatId });
  if (!target) return null;

  const [before, after] = await Promise.all([
    db
      .chatMessages()
      .find({ chatId, timestamp: { $lt: target.timestamp } })
      .sort({ timestamp: -1, _id: -1 })
      .limit(WINDOW_SIDE)
      .toArray(),
    db
      .chatMessages()
      .find({ chatId, timestamp: { $gte: target.timestamp }, _id: { $ne: target._id } })
      .sort({ timestamp: 1, _id: 1 })
      .limit(WINDOW_SIDE)
      .toArray(),
  ]);
  const messages = await withSenders(db, [...before.reverse(), target, ...after]);

  const ids = messages.map((message) => String(message._id));
  const [receipts, reactions, files] = await Promise.all([
    db.readReceipts().find({ messageId: { $in: ids } }).toArray(),
    db.chatReactions().find({ messageId: { $in: ids } }).toArray(),
    db
      .files()
      .find({ key: { $in: messages.flatMap((message) => message.attachments ?? []) } })
      .toArray(),
  ]);
  const signed = await signAttachments(files);

  return messages.map((message) => {
    const id = String(message._id);
    const isRead: Record<string, boolean> = {};
    for (const receipt of receipts) if (receipt.messageId === id) isRead[receipt.userId] = !!receipt.readAt;
    const { viewOnceOpens, viewOnceDeleteAfter, ...rest } = message as typeof message & {
      viewOnceOpens?: Record<string, string>;
      viewOnceDeleteAfter?: string;
    };
    void viewOnceDeleteAfter;
    return {
      ...rest,
      _id: id,
      isRead,
      reactions: reactions.filter((reaction) => reaction.messageId === id),
      ...(rest.viewOnce
        ? { attachments: [], viewOnceOpenedBy: Object.keys(viewOnceOpens ?? {}) }
        : { attachments: signed.filter((file) => (message.attachments ?? []).includes(file.key)) }),
    };
  }) as unknown as MessageAttributes[];
}
