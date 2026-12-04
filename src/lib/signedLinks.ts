/**
 * Client-side rules for chat file links, which expire. A cached message can outlive its link, so
 * the app asks the server for new ones before they stop working.
 */

const CHAT_FILES_HOST = /^files-for-chat\.s3([.-][a-z0-9-]+)*\.amazonaws\.com$/;

/** Ask for a new link when the old one has less than this left. */
export const REFRESH_MARGIN_MS = 60 * 60 * 1000;

function parseAmzDate(value: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

/** When a signed link stops working, or null when it is not a signed link. */
export function linkExpiresAt(url: string): number | null {
  try {
    const params = new URL(url).searchParams;
    const start = parseAmzDate(params.get("X-Amz-Date") ?? "");
    const seconds = Number(params.get("X-Amz-Expires"));
    return start !== null && Number.isFinite(seconds) && seconds > 0 ? start + seconds * 1000 : null;
  } catch {
    return null;
  }
}

/** Whether a link points at the private chat files bucket. */
export function isChatFileHost(url: string): boolean {
  try {
    return CHAT_FILES_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * Whether this attachment link should be replaced: a chat file link that is unsigned (saved before
 * files became private) or that expires within the margin. Links to anywhere else are left alone.
 */
export function needsFreshLink(url: string | undefined, now: number = Date.now(), margin: number = REFRESH_MARGIN_MS): boolean {
  if (!url) return false;
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  if (!CHAT_FILES_HOST.test(host)) return false;
  const expires = linkExpiresAt(url);
  return expires === null || expires - now < margin;
}
