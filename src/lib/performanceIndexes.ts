import type { Db, IndexSpecification } from "mongodb";

import { USERNAME_COLLATION } from "./usernameRules";

/**
 * Indexes for the queries the API runs on every request. All are plain (non-unique) so they
 * cannot fail on existing duplicates. Unique rules live with their own migrations
 * (chat participants, followers, email). Built by `npm run indexes:create`.
 */
export interface WantedIndex {
  collection: string;
  key: Record<string, 1 | -1>;
  name: string;
  collation?: { locale: string; strength: number };
}

export const PERFORMANCE_INDEXES: WantedIndex[] = [
  // Chat list: "my chats", "who is in these chats", message pages, receipts, reactions
  { collection: "Chat_Participants", key: { userId: 1, chatId: 1 }, name: "perf_participants_user_chat" },
  { collection: "Chat_Messages", key: { chatId: 1, timestamp: -1 }, name: "perf_messages_chat_time" },
  { collection: "Chat_Messages", key: { receiverId: 1, timestamp: -1 }, name: "perf_messages_receiver_time" },
  { collection: "Chat_Reactions", key: { messageId: 1 }, name: "perf_reactions_message" },
  { collection: "Chat_Read_Receipts", key: { messageId: 1 }, name: "perf_receipts_message" },
  { collection: "Chat_Read_Receipts", key: { chatId: 1, readAt: 1 }, name: "perf_receipts_chat_read" },
  // Call history: one person's calls, newest first
  { collection: "Calls", key: { people: 1, endedAt: -1, _id: -1 }, name: "perf_calls_person_time" },
  { collection: "Files", key: { key: 1 }, name: "perf_files_key" },

  // Posts and the interaction flags on every post list
  { collection: "Posts", key: { PostID: 1 }, name: "perf_posts_postid" },
  { collection: "Posts", key: { UserId: 1, TimeOfPost: -1, _id: -1 }, name: "perf_posts_author_time_id" },
  { collection: "Posts", key: { TimeOfPost: -1, _id: -1 }, name: "perf_posts_time_id" },
  { collection: "Posts_Shares", key: { TimeOfPost: -1, _id: -1 }, name: "perf_shares_time_id" },
  // Explore photos and videos tabs: one kind, newest first.
  { collection: "Posts", key: { MediaKind: 1, TimeOfPost: -1, _id: -1 }, name: "perf_posts_kind_time" },
  { collection: "Posts_Shares", key: { MediaKind: 1, TimeOfPost: -1, _id: -1 }, name: "perf_shares_kind_time" },
  { collection: "Posts_Shares", key: { OriginalPostId: 1, UserId: 1 }, name: "perf_shares_original_user" },
  { collection: "Posts_Shares", key: { PostID: 1 }, name: "perf_shares_postid" },
  { collection: "Posts_Shares", key: { UserId: 1, TimeOfPost: -1, _id: -1 }, name: "perf_shares_author_time_id" },
  { collection: "Posts_Likes", key: { postId: 1, userId: 1 }, name: "perf_likes_post_user" },
  { collection: "Posts_Bookmarks", key: { postId: 1, userId: 1 }, name: "perf_bookmarks_post_user" },
  { collection: "Posts_Comments", key: { TimeOfPost: -1, _id: -1 }, name: "perf_comments_time_id" },
  { collection: "Posts_Comments", key: { PostID: 1 }, name: "perf_comments_postid" },
  { collection: "Posts_Comments", key: { ParentId: 1, TimeOfPost: -1 }, name: "perf_comments_parent_time" },

  // People
  { collection: "Followers", key: { followerId: 1, followedId: 1 }, name: "perf_followers_pair" },
  { collection: "Followers", key: { followedId: 1 }, name: "perf_followers_followed" },
  { collection: "Users", key: { username: 1 }, name: "perf_users_username", collation: USERNAME_COLLATION },
  { collection: "Users", key: { followers: -1, _id: 1 }, name: "perf_users_popular" },

  // Notifications list and unread badge
  { collection: "Notifications", key: { userId: 1, createdAt: -1, _id: -1 }, name: "perf_notifications_user_time" },
  // The unread badge: a count answered from the index alone, with or without blocked actors.
  { collection: "Notifications", key: { userId: 1, readAt: 1, actorId: 1 }, name: "perf_notifications_unread" },
];

const sameKey = (a: Record<string, number>, b: Record<string, number>) =>
  JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b));

const sameCollation = (a?: { locale?: string; strength?: number }, b?: { locale?: string; strength?: number }) =>
  (a?.locale ?? "simple") === (b?.locale ?? "simple") && (a?.strength ?? 3) === (b?.strength ?? 3);

/** An index with the same keys and collation (even a unique or differently named one) already serves the query. */
export function isCovered(
  wanted: WantedIndex,
  existing: { key: Record<string, number>; collation?: { locale?: string; strength?: number } }[]
): boolean {
  return existing.some(
    (index) => sameKey(index.key, wanted.key) && sameCollation(index.collation, wanted.collation)
  );
}

export interface IndexReport {
  name: string;
  collection: string;
  status: "created" | "exists" | "would-create" | "failed";
  error?: string;
}

/** Creates what is missing. Safe to run repeatedly; with `dryRun` it only reports. */
export async function ensurePerformanceIndexes(
  db: Db,
  { dryRun = false, indexes = PERFORMANCE_INDEXES }: { dryRun?: boolean; indexes?: WantedIndex[] } = {}
): Promise<IndexReport[]> {
  const reports: IndexReport[] = [];
  const existingByCollection = new Map<string, Awaited<ReturnType<ReturnType<Db["collection"]>["indexes"]>>>();

  for (const wanted of indexes) {
    const base = { name: wanted.name, collection: wanted.collection };
    try {
      let existing = existingByCollection.get(wanted.collection);
      if (!existing) {
        const present = (await db.listCollections({ name: wanted.collection }).toArray()).length > 0;
        existing = present ? await db.collection(wanted.collection).indexes() : [];
        existingByCollection.set(wanted.collection, existing);
      }
      if (isCovered(wanted, existing as never)) {
        reports.push({ ...base, status: "exists" });
      } else if (dryRun) {
        reports.push({ ...base, status: "would-create" });
      } else {
        await db.collection(wanted.collection).createIndex(wanted.key as IndexSpecification, {
          name: wanted.name,
          ...(wanted.collation ? { collation: wanted.collation } : {}),
        });
        reports.push({ ...base, status: "created" });
      }
    } catch (error) {
      reports.push({ ...base, status: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }
  return reports;
}
