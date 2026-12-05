import type { StatusGroup } from "@/lib/types/status";

type Failure = { ok: false; message: string };

async function messageOf(res: Response, fallback: string) {
  const body = (await res.json().catch(() => ({}))) as { message?: string };
  return body.message || fallback;
}

export type ChatSendResult =
  | { ok: true; sent: number; failed: { chatId: string; error?: string }[] }
  | Failure;

/** Sends a reel to some chats as a link. `failed` lists the chats that left it out (not a member, admins only...). */
export async function sendReelToChats(postId: string, chatIds: string[]): Promise<ChatSendResult> {
  try {
    const res = await fetch("/api/post-share/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postId, chatIds }),
    });
    if (!res.ok) return { ok: false, message: await messageOf(res, "Could not send the reel") };
    const body = (await res.json().catch(() => ({}))) as {
      data?: { results?: { chatId: string; ok: boolean; error?: string }[] };
    };
    const results = body.data?.results ?? [];
    const failed = results.filter((result) => !result.ok);
    return { ok: true, sent: results.length - failed.length, failed };
  } catch {
    return { ok: false, message: "Could not send the reel" };
  }
}

export type StatusShareResult = { ok: true; group: StatusGroup | null } | Failure;

/** Adds a reel to the signed-in user's own status. */
export async function addReelToStatus(postId: string): Promise<StatusShareResult> {
  try {
    const res = await fetch("/api/statuses/share-post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postId }),
    });
    if (!res.ok) return { ok: false, message: await messageOf(res, "Could not add the reel to your status") };
    const body = (await res.json().catch(() => ({}))) as { data?: StatusGroup[] };
    return { ok: true, group: body.data?.[0] ?? null };
  } catch {
    return { ok: false, message: "Could not add the reel to your status" };
  }
}
