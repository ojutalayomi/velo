import { ObjectId } from "mongodb";

import { signAttachments } from "@/lib/signedChatFiles";

/** How many messages one refresh call may name. */
export const MAX_REFRESH_MESSAGES = 50;

/** The valid, distinct message ids of a request body, or null when it is not a usable request. */
export function parseRefreshRequest(body: unknown): string[] | null {
  const raw = (body as { messageIds?: unknown } | null)?.messageIds;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_REFRESH_MESSAGES) return null;
  const ids = [...new Set(raw.filter((id): id is string => typeof id === "string" && ObjectId.isValid(id)))];
  return ids.length > 0 ? ids : null;
}

export type FreshLink = { key: string; url: string };

type DbLike = {
  chatMessages: () => { find: (q: unknown, o?: unknown) => { toArray: () => Promise<Array<Record<string, unknown>>> } };
  chatParticipants: () => { find: (q: unknown, o?: unknown) => { toArray: () => Promise<Array<Record<string, unknown>>> } };
  files: () => { find: (q: unknown, o?: unknown) => { toArray: () => Promise<Array<Record<string, unknown>>> } };
};

/**
 * New signed links for the files of these messages, for a member of the chat only. Anything the
 * person may not see (not a member, view once, no file, unknown message) is simply left out.
 */
export async function refreshChatFileLinks(
  db: DbLike,
  userId: string,
  messageIds: string[],
  sign: typeof signAttachments = signAttachments
): Promise<Record<string, FreshLink[]>> {
  const messages = await db
    .chatMessages()
    .find({ _id: { $in: messageIds.map((id) => new ObjectId(id)) } }, { projection: { chatId: 1, attachments: 1, viewOnce: 1 } })
    .toArray();
  if (messages.length === 0) return {};

  const chatIds = [...new Set(messages.map((m) => String(m.chatId)))];
  const memberships = await db
    .chatParticipants()
    .find({ userId, chatId: { $in: chatIds } }, { projection: { chatId: 1 } })
    .toArray();
  const memberOf = new Set(memberships.map((m) => String(m.chatId)));

  const allowed = messages.filter(
    (m) => memberOf.has(String(m.chatId)) && !m.viewOnce && Array.isArray(m.attachments) && m.attachments.length > 0
  );
  const keys = [...new Set(allowed.flatMap((m) => (m.attachments as unknown[]).map(String)))];
  if (keys.length === 0) return {};

  const files = (await db.files().find({ key: { $in: keys } }, { projection: { key: 1, url: 1 } }).toArray()) as Array<{
    key: string;
    url?: string;
  }>;
  const signed = await sign(files);
  const byKey = new Map(signed.map((file) => [file.key, file.url ?? ""]));

  const out: Record<string, FreshLink[]> = {};
  for (const message of allowed) {
    const links = (message.attachments as unknown[])
      .map(String)
      .filter((key) => byKey.get(key))
      .map((key) => ({ key, url: byKey.get(key) as string }));
    if (links.length > 0) out[String(message._id)] = links;
  }
  return out;
}
