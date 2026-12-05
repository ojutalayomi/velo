import type { MongoDBClient } from "@/lib/mongodb";

/**
 * Marks the posts whose author has turned off "Share to status" with `AllowStatusShare: false`, so the
 * share menu can leave the option out. One query for the whole page, and only authors who switched it
 * off are returned: everyone else (no saved settings, or it left on) is allowed, and their posts are
 * left exactly as they were. The server checks again when a status is made; this only saves a button
 * that would be refused.
 */
export async function withStatusSharing<T extends { UserId?: string }>(
  db: MongoDBClient,
  posts: T[]
): Promise<(T & { AllowStatusShare?: false })[]> {
  const ids = Array.from(new Set(posts.map((post) => post.UserId).filter((id): id is string => !!id)));
  if (ids.length === 0) return posts;
  const off = await db
    .userSettings()
    .find({ userId: { $in: ids }, allowStatusSharing: false }, { projection: { userId: 1 } })
    .toArray();
  if (off.length === 0) return posts;
  const blocked = new Set(off.map((doc) => String(doc.userId)));
  return posts.map((post) => (post.UserId && blocked.has(post.UserId) ? { ...post, AllowStatusShare: false as const } : post));
}
