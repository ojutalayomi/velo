import type { ClientPostSchema } from "@/lib/types/type";

const ONLY_A_URL = /^https?:\/\/[^\s]+$/i;

/**
 * The link to preview under a post that is nothing but a link: a caption that is a single URL,
 * with no media, GIF or poll, and not a repost or quote. Null for every other post.
 */
export function linkOnlyPostUrl(
  post: Pick<ClientPostSchema, "Caption" | "Image" | "Poll" | "Gif" | "Type">
): string | null {
  if (post.Type === "repost" || post.Type === "quote") return null;
  if ((post.Image?.length ?? 0) > 0 || post.Poll || post.Gif) return null;
  const caption = (post.Caption ?? "").trim();
  return ONLY_A_URL.test(caption) ? caption : null;
}
