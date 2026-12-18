import { type MessageHit, toMessageHit, UNSEARCHABLE_TYPES } from "@/lib/chatSearch";
import { DELETED_MARKER } from "@/lib/messageDeletion";
import type { MessageAttributes } from "@/lib/types/type";

/**
 * Searching the messages the browser already holds (the newest ones, plus any older pages that
 * were scrolled in). It answers at once and works offline; the server search adds what is older.
 * The rules match the server's: no deleted placeholders, view once, system or structured messages.
 */

export const LOCAL_HIT_LIMIT = 200;

type Searchable = Pick<
  MessageAttributes,
  "_id" | "chatId" | "content" | "messageType" | "timestamp" | "sender" | "chatType" | "viewOnce"
>;

export function searchLoadedMessages(
  messages: readonly Searchable[],
  query: string,
  allow: (chatId: string) => boolean = () => true,
  limit: number = LOCAL_HIT_LIMIT
): MessageHit[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits: Searchable[] = [];
  for (const message of messages) {
    if (typeof message.content !== "string" || !message.content) continue;
    if (message.viewOnce || message.content.endsWith(DELETED_MARKER)) continue;
    if (UNSEARCHABLE_TYPES.includes(message.messageType)) continue;
    if (!message.content.toLowerCase().includes(needle)) continue;
    if (!allow(String(message.chatId))) continue;
    hits.push(message);
  }
  return sortNewestFirst(hits.map((message) => toMessageHit(message))).slice(0, limit);
}

const time = (hit: MessageHit) => new Date(hit.timestamp).getTime() || 0;

function sortNewestFirst(hits: MessageHit[]): MessageHit[] {
  return hits.sort((a, b) => time(b) - time(a));
}

/** Both lists as one, a message that is in both once (the first list's copy), newest first. */
export function mergeHits(first: readonly MessageHit[], second: readonly MessageHit[]): MessageHit[] {
  const seen = new Set<string>();
  const out: MessageHit[] = [];
  for (const hit of [...first, ...second]) {
    if (seen.has(hit._id)) continue;
    seen.add(hit._id);
    out.push(hit);
  }
  return sortNewestFirst(out);
}
