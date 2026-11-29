import type { MongoDBClient } from "@/lib/mongodb";

/** The bucket status photos, videos and voice notes are uploaded to (and forwarded copies are made in). */
export const STATUS_MEDIA_BUCKET = "post-s";

const STATUS_MEDIA_HOST = /^post-s\.s3([.-][a-z0-9-]+)*\.amazonaws\.com$/;
const FORWARD_PREFIX = "status-forward/";

/** The object key a status-bucket link points at, or null for anything else (other buckets, odd spellings). */
export function statusMediaKey(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 1024) return null;
  // One object, one spelling: dot segments and encoded separators are refused outright.
  if (/\\|%2e|%2f|%5c|(^|\/)\.{1,2}(\/|$)/i.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
  if (!STATUS_MEDIA_HOST.test(url.hostname)) return null;
  let key: string;
  try {
    key = decodeURIComponent(url.pathname.slice(1));
  } catch {
    return null;
  }
  if (!key || /[\u0000-\u001f]/.test(key)) return null;
  if (key.split("/").some((part) => part === "" || part === "." || part === "..")) return null;
  return key;
}

/** New uploads are keyed `YYYY/M/D/<uploaderId>/<name>`, so the uploader is part of the object's name. */
export function mediaKeyOwner(key: string): string | null {
  const parts = key.split("/");
  return parts.length >= 5 && /^[0-9a-f]{24}$/i.test(parts[3]) ? parts[3].toLowerCase() : null;
}

/**
 * The objects that deleting these statuses may remove. A status holds a link its author supplied,
 * so an object is only removed when it is provably the author's: uploaded under their id, or a copy
 * made by forwarding a chat message (`status-forward/`, made by the server for the status), and no
 * other status or post still shows it.
 */
export async function deletableStatusKeys(
  db: MongoDBClient,
  statuses: { _id: unknown; mediaUrl?: unknown }[],
  ownerId: string
): Promise<string[]> {
  const ids = statuses.map((s) => s._id);
  const keys: string[] = [];
  for (const status of statuses) {
    const link = status.mediaUrl;
    const key = statusMediaKey(link);
    if (!key || keys.includes(key)) continue;
    const owned = mediaKeyOwner(key) === ownerId.toLowerCase() || key.startsWith(FORWARD_PREFIX);
    if (!owned) continue;

    if (await db.statuses().findOne({ mediaUrl: link as string, _id: { $nin: ids as never[] } }, { projection: { _id: 1 } })) continue;
    let used = false;
    for (const collection of [db.posts(), db.postsComments(), db.postsShares()]) {
      if (await collection.findOne({ Image: link as never }, { projection: { _id: 1 } })) {
        used = true;
        break;
      }
    }
    if (!used) keys.push(key);
  }
  return keys;
}
