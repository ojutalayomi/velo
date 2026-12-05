import type { ClientPostSchema } from "@/lib/types/type";

const ONLY_A_URL = /^https?:\/\/[^\s]+$/i;
const FIRST_URL = /https?:\/\/[^\s]+/i;
/** What ends a sentence or closes a bracket right after a link, and is not part of it. */
const TRAILING_PUNCTUATION = /[.,;:!?)\]}'"”’]+$/;

export interface CaptionLink {
  url: string;
  /** The caption is nothing but this link: the preview card can stand in for the text. */
  linkOnly: boolean;
}

/**
 * The link to preview under a post that is only a caption (no media, GIF or poll, not a repost or
 * quote): the first link in it. `linkOnly` says whether the caption is just that link, in which case
 * the card is shown instead of the text. Null for every other post.
 */
export function captionLink(
  post: Pick<ClientPostSchema, "Caption" | "Image" | "Poll" | "Gif" | "Type">
): CaptionLink | null {
  if (post.Type === "repost" || post.Type === "quote") return null;
  if ((post.Image?.length ?? 0) > 0 || post.Poll || post.Gif) return null;
  const caption = (post.Caption ?? "").trim();
  if (ONLY_A_URL.test(caption)) return { url: caption, linkOnly: true };

  const found = FIRST_URL.exec(caption)?.[0].replace(TRAILING_PUNCTUATION, "");
  return found && /^https?:\/\/[^/?#]/i.test(found) ? { url: found, linkOnly: false } : null;
}
