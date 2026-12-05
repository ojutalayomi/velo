/**
 * The chain of posts above a comment: the comment answers a post, which may itself be a comment
 * answering another, and so on up to the post that started the thread.
 */

/** A thread this deep is not a conversation any more; stop climbing rather than climb forever. */
export const MAX_ANCESTORS = 25;

type Linked = { Type?: string; ParentId?: string; PostID?: string };

/**
 * The id of the post to load next when the reader asks for "the parent": the parent of the
 * highest post held so far (the newest ancestor, or the post itself when none is loaded yet).
 * Null when the chain has reached its top, is already long enough, or would loop back on itself.
 */
export function nextAncestorId(
  post: Linked | null | undefined,
  ancestors: readonly Linked[]
): string | null {
  if (!post || ancestors.length >= MAX_ANCESTORS) return null;
  const top = ancestors[0] ?? post;
  if (top.Type !== "comment" || !top.ParentId) return null;
  const held = new Set([post, ...ancestors].map((p) => p.PostID));
  return held.has(top.ParentId) ? null : top.ParentId;
}
