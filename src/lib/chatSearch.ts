import type { Filter } from "mongodb";

import { DELETED_MARKER } from "@/lib/messageDeletion";
import { escapeRegex } from "@/lib/searchText";
import type { MessageSchema, MessageType } from "@/lib/types/type";

/**
 * Message search across the chats a person belongs to. The rules live here, apart from the route,
 * so they can be tested: which messages are searchable at all, and how a query becomes a filter.
 */

/** Messages whose `content` is not words someone wrote (JSON, a label, a link target...). */
export const UNSEARCHABLE_TYPES: MessageType[] = [
  "Announcement",
  "Poll",
  "PollResponse",
  "PollEnd",
  "PollResult",
  "Call",
  "Sticker",
  "Location",
  "Contact",
  "AnimatedGIF",
];

export const SEARCH_PAGE_SIZE = 20;
/** Past this many skipped hits a person should refine the query; it also bounds the scan. */
export const SEARCH_MAX_SKIP = 200;
export const SEARCH_MAX_TIME_MS = 5000;

const DELETED_PATTERN = new RegExp(`${escapeRegex(DELETED_MARKER)}$`);

/**
 * `chatIds` are the chats the person is in (and has not deleted); the query is the normalised one.
 * Never matches: deleted-for-everyone placeholders, view once messages, system and structured
 * messages. Messages from people the viewer blocked are left out.
 */
export function buildMessageSearchFilter(
  chatIds: string[],
  query: string,
  blockedSenderIds: string[] = []
): Filter<MessageSchema> {
  return {
    chatId: { $in: chatIds },
    $and: [
      { content: { $regex: escapeRegex(query), $options: "i" } },
      { content: { $not: DELETED_PATTERN } },
    ],
    viewOnce: { $ne: true },
    messageType: { $nin: UNSEARCHABLE_TYPES },
    ...(blockedSenderIds.length > 0 ? { "sender.id": { $nin: blockedSenderIds } } : {}),
  } as Filter<MessageSchema>;
}

/** Searching inside one chat: only that chat, and only if the person is in it. */
export function scopeToChat(memberChatIds: string[], chatId: string | undefined): string[] {
  return chatId ? memberChatIds.filter((id) => id === chatId) : memberChatIds;
}

export type MessageHit = {
  _id: string;
  chatId: string;
  chatType?: string;
  content: string;
  messageType: string;
  timestamp: string;
  sender: { id: string; name?: string; username?: string; displayPicture?: string };
};

/** What the screen needs from a message, with the text capped so a long post can't bloat the reply. */
export function toMessageHit(message: {
  _id: unknown;
  chatId: unknown;
  chatType?: string;
  content?: string;
  messageType?: string;
  timestamp?: string;
  sender?: { id?: string; name?: string; username?: string; displayPicture?: string };
}): MessageHit {
  return {
    _id: String(message._id),
    chatId: String(message.chatId),
    chatType: message.chatType,
    content: (message.content ?? "").slice(0, 600),
    messageType: message.messageType ?? "Text",
    timestamp: message.timestamp ?? "",
    sender: {
      id: message.sender?.id ?? "",
      name: message.sender?.name,
      username: message.sender?.username,
      displayPicture: message.sender?.displayPicture,
    },
  };
}
