/**
 * Offers the assistant adds to the end of its reply, as links on lines of their own
 * (`velo-socket/src/lib/botActions.ts` writes them; keep in step). Shown as buttons, and only in the
 * assistant's own chat: anyone can type such a link, but a button must come from the assistant. Pure.
 */
export type AiPersonAction = "follow" | "unfollow" | "mute" | "unmute";
export type AiAction =
  | { kind: AiPersonAction; userId: string; username: string }
  | { kind: "post"; text: string };

const PERSON_ACTIONS: readonly string[] = ["follow", "unfollow", "mute", "unmute"];
const LINE = /^\[[^\]]*\]\((\/[^)\s]*[?&]ai=[^)\s]*)\)$/;

function parseAction(href: string): AiAction | null {
  try {
    const url = new URL(href, "https://app.invalid");
    const kind = url.searchParams.get("ai") ?? "";
    if (kind === "post") {
      const text = url.searchParams.get("text")?.trim();
      return text ? { kind, text } : null;
    }
    const userId = url.searchParams.get("id") ?? "";
    const username = decodeURIComponent(url.pathname.slice(1));
    if (!PERSON_ACTIONS.includes(kind) || !/^[a-f\d]{24}$/i.test(userId) || !username || username.includes("/")) return null;
    return { kind: kind as AiPersonAction, userId, username };
  } catch {
    return null;
  }
}

/** The reply without its offers, and the offers. Only lines at the very end count. */
export function splitAiActions(content: string): { text: string; actions: AiAction[] } {
  const lines = content.trimEnd().split("\n");
  const actions: AiAction[] = [];
  while (lines.length) {
    const href = LINE.exec(lines[lines.length - 1].trim())?.[1];
    const action = href ? parseAction(href) : null;
    if (!action) break;
    actions.unshift(action);
    lines.pop();
  }
  return actions.length ? { text: lines.join("\n").trimEnd(), actions } : { text: content, actions };
}

/** The button's words come from what it does, never from the message. */
export function aiActionLabel(action: AiAction): string {
  if (action.kind === "post") return "Review this post";
  return `${action.kind[0].toUpperCase()}${action.kind.slice(1)} @${action.username}`;
}
