import type { MessageAttributes } from "@/lib/types/type";
import { needsFreshLink } from "@/lib/signedLinks";

export const REFRESH_BATCH = 50;

/** Ids of the messages whose file links are stale, newest first, without view once messages. */
export function staleMessageIds(messages: MessageAttributes[], now: number = Date.now(), skip?: (id: string) => boolean): string[] {
  const ids: string[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    const id = message?._id ? String(message._id) : "";
    if (!id || message.viewOnce || skip?.(id)) continue;
    if ((message.attachments ?? []).some((a) => needsFreshLink(a?.url, now))) ids.push(id);
  }
  return ids;
}

export type FreshLinks = Record<string, { key: string; url: string }[]>;

export async function fetchFreshLinks(messageIds: string[], fetcher: typeof fetch = fetch): Promise<FreshLinks> {
  const out: FreshLinks = {};
  for (let i = 0; i < messageIds.length; i += REFRESH_BATCH) {
    const res = await fetcher("/api/chat-files/refresh", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageIds: messageIds.slice(i, i + REFRESH_BATCH) }),
    });
    if (!res.ok) continue;
    const body = (await res.json()) as { links?: FreshLinks };
    Object.assign(out, body.links ?? {});
  }
  return out;
}
