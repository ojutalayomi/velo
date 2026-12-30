/**
 * Who may change a post's caption, and until when: a verified author, for 24 hours after it went
 * live. Mirrored in `velo/src/lib/postEdit.ts` and `velo-socket/src/lib/postEdit.ts` (keep in step).
 */
export const POST_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type EditablePost = {
  UserId?: unknown;
  Type?: unknown;
  TimeOfPost?: unknown;
  scheduledFor?: unknown;
  hidden?: unknown;
  Image?: unknown;
  Gif?: unknown;
  Poll?: unknown;
};

/** Why this person can't edit this post now, or null when they can. */
export function editBlocker(
  post: EditablePost,
  viewer: { id: string; verified: unknown },
  now: number = Date.now()
): string | null {
  if (!viewer.id || String(post.UserId) !== viewer.id) return "You can only edit your own posts.";
  if (post.Type !== "post" && post.Type !== "quote") return "This can't be edited.";
  if (post.scheduledFor || post.hidden === true) return "This post can't be edited right now.";
  if (viewer.verified !== true) return "Only verified accounts can edit posts.";
  const posted = Date.parse(String(post.TimeOfPost ?? ""));
  if (Number.isNaN(posted) || now - posted >= POST_EDIT_WINDOW_MS) {
    return "Posts can only be edited for 24 hours.";
  }
  return null;
}

/** Whether the post still shows something when its caption is empty. */
export function canHaveEmptyCaption(post: EditablePost): boolean {
  return Boolean((Array.isArray(post.Image) && post.Image.length > 0) || post.Gif || post.Poll || post.Type === "quote");
}
