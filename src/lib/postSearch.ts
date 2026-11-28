import { excludeAuthors } from "@/lib/hiddenAuthors";
import type { MongoDBClient } from "@/lib/mongodb";
import { withAuthors } from "@/lib/postAuthors";
import type { ClientPostSchema, PostSchema } from "@/lib/types/type";

/** Escape user input for safe use inside a MongoDB `$regex` pattern. */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type CaptionSearchKind = "hashtag" | "text";

/**
 * Build a case-insensitive regex for caption search.
 * - `hashtag`: match a complete ASCII #\w+ token, never a tag prefix.
 * - `text`: substring match (escaped).
 */
export function buildCaptionRegex(kind: CaptionSearchKind, raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (kind === "hashtag") {
    if (!/^[A-Za-z0-9_]+$/.test(trimmed)) return null;
    return `#${escapeRegex(trimmed)}(?![A-Za-z0-9_])`;
  }
  return escapeRegex(trimmed);
}

export async function fetchPostsByCaptionMatch(
  db: MongoDBClient,
  opts: {
    kind: CaptionSearchKind;
    term: string;
    skip: number;
    limit: number;
    /** Authors the viewer blocked or muted. */
    excludeAuthorIds?: string[];
  }
): Promise<{ posts: ClientPostSchema[]; hasMore: boolean }> {
  const pattern = buildCaptionRegex(opts.kind, opts.term);
  if (!pattern) {
    return { posts: [], hasMore: false };
  }

  const fetchLimit = opts.limit + 1;
  const publicMatch = {
    $match: {
      Visibility: "everyone",
      scheduledFor: { $exists: false },
      hidden: { $ne: true },
      Caption: { $regex: pattern, $options: "i" },
      ...excludeAuthors(opts.excludeAuthorIds ?? []),
    },
  };

  const cursor = db
    .posts()
    .aggregate([
      publicMatch,
      { $unionWith: { coll: "Posts_Shares", pipeline: [publicMatch] } },
      { $unionWith: { coll: "Posts_Comments", pipeline: [publicMatch] } },
      { $sort: { TimeOfPost: -1 } },
      { $skip: opts.skip },
      { $limit: fetchLimit },
    ]);

  const batch = await cursor.toArray();
  const hasMore = batch.length > opts.limit;
  const posts = await withAuthors(db, batch.slice(0, opts.limit) as unknown as PostSchema[]);

  return { posts, hasMore };
}
