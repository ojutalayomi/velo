import { normalizeVisibility, replyPolicy, type PostVisibility, type ReplyPolicy } from "@/lib/postVisibility";

type CommentRow = { PostID: string; ParentId?: unknown; Visibility?: unknown; WhoCanComment?: unknown };
type RootRow = { PostID: string; Visibility?: unknown; WhoCanComment?: unknown };

export type CommentAudienceFix = { PostID: string; Visibility: PostVisibility; WhoCanComment: ReplyPolicy };

/** The post at the top of each comment's thread, or null when it cannot be found. Cycles and very deep chains give up. */
export function threadRootIds(comments: CommentRow[]): Map<string, string | null> {
  const byId = new Map(comments.map((c) => [c.PostID, c]));
  const out = new Map<string, string | null>();
  for (const c of comments) {
    let parentId = typeof c.ParentId === "string" ? c.ParentId : "";
    let hops = 0;
    while (parentId && byId.has(parentId) && hops++ < 50) {
      const next = byId.get(parentId)!.ParentId;
      parentId = typeof next === "string" ? next : "";
    }
    out.set(c.PostID, parentId && !byId.has(parentId) ? parentId : null);
  }
  return out;
}

/**
 * Comments that are saved with a wider audience than the thread they belong to. Until now a comment
 * kept whatever audience its author's client sent, so a "public" comment under a friends-only or
 * private post could be found in public search. A comment takes its thread's audience.
 */
export function planCommentAudienceFixes(comments: CommentRow[], roots: RootRow[]): CommentAudienceFix[] {
  const rootById = new Map(roots.map((r) => [r.PostID, r]));
  const rootOf = threadRootIds(comments);
  const fixes: CommentAudienceFix[] = [];
  for (const c of comments) {
    const rootId = rootOf.get(c.PostID);
    const root = rootId ? rootById.get(rootId) : undefined;
    if (!root) continue;
    const Visibility = normalizeVisibility(root.Visibility);
    const WhoCanComment = replyPolicy(root);
    if (c.Visibility === Visibility && c.WhoCanComment === WhoCanComment) continue;
    fixes.push({ PostID: c.PostID, Visibility, WhoCanComment });
  }
  return fixes;
}
