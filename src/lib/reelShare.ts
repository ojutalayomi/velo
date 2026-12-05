import { isImageUrl } from "@/lib/mediaType";
import { normalizeVisibility } from "@/lib/postVisibility";

/** Photos and videos a status can hold at once (the same ceiling as the composer). */
export const MAX_REEL_STATUS_ITEMS = 10;
/** Chats a reel can be sent to at once (the same ceiling as forwarding). */
export const MAX_REEL_CHATS = 5;

/** Where a reel opens: the reels page, starting at this post. */
export const reelPath = (postId: string) => `/explore/reel?start=${encodeURIComponent(postId)}`;

/** The full link sent in a chat. Chat recognises it as a link into the app and opens it without a reload. */
export const reelUrl = (origin: string, postId: string) => `${origin.replace(/\/+$/, "")}${reelPath(postId)}`;

type Sharable = {
  Type?: string;
  Visibility?: string;
  Image?: readonly string[];
  scheduledFor?: string;
  hidden?: boolean;
};

/**
 * Why a post can't be shared as a reel (sent to a chat, or added to a status), or null when it can.
 * Only a public post that has something to watch qualifies: a status and a link in a chat leave the
 * circle the post was written for, so "friends" and "only me" posts stay where they are.
 */
export function reelShareBlockReason(post: Sharable): string | null {
  if (post.hidden || post.scheduledFor) return "This post isn't available";
  if (post.Type !== "post") return "Only posts can be shared as a reel";
  if (normalizeVisibility(post.Visibility) !== "everyone") return "Only public posts can be shared";
  if (!post.Image?.some((url) => typeof url === "string" && url)) return "There's no photo or video to share";
  return null;
}

const AUDIO_URL = /\.(mp3|wav|ogg|oga|m4a|aac|flac)([-_]\w+)?([?#].*)?$/i;

export type ReelMedia = { url: string; mediaType: "image" | "video" };

/** The photos and videos of a post, in order, for a status (voice and audio files have no place in one). */
export function reelMediaFor(urls: readonly string[] | undefined): ReelMedia[] {
  const media: ReelMedia[] = [];
  for (const url of urls ?? []) {
    if (typeof url !== "string" || !url || AUDIO_URL.test(url)) continue;
    media.push({ url, mediaType: isImageUrl(url) ? "image" : "video" });
    if (media.length === MAX_REEL_STATUS_ITEMS) break;
  }
  return media;
}

/** The storage key an object link points at (its decoded path), or null for anything else. */
export function storageKeyOf(url: string): string | null {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\/+/, "")) || null;
  } catch {
    return null;
  }
}

/** The bucket an S3 link names in its host (`post-s.s3.us-east-1.amazonaws.com` is `post-s`). */
export function bucketOf(url: string): string | null {
  try {
    const [bucket] = new URL(url).hostname.split(".s3");
    return bucket && bucket !== new URL(url).hostname ? bucket : null;
  } catch {
    return null;
  }
}

/** The words under a reel added to a status, crediting who made it. */
export const reelStatusCaption = (username: string) => (username ? `Reel by @${username}` : "Reel");
