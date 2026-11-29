import { WithId } from "mongodb";

import { MongoDBClient } from "./mongodb";
import { PostSchema } from "./types/type";

/**
 * Add interaction flags (Liked, Shared, Bookmarked, IsFollowing) to posts for a specific user.
 * Four queries for the whole page, whatever its size, instead of up to four per post.
 */
export async function addInteractionFlags(
  db: MongoDBClient,
  posts: WithId<PostSchema>[],
  userId: string
) {
  if (!userId || posts.length === 0) return;

  const postIds = [...new Set(posts.map((post) => post.PostID).filter(Boolean))];
  const authorIds = [
    ...new Set(posts.map((post) => post.UserId).filter((id) => id && id !== userId)),
  ];

  const [likes, shares, bookmarks, follows] = await Promise.all([
    postIds.length
      ? db.postsLikes().find({ postId: { $in: postIds }, userId }, { projection: { postId: 1 } }).toArray()
      : [],
    postIds.length
      ? db
          .postsShares()
          .find({ OriginalPostId: { $in: postIds }, UserId: userId }, { projection: { OriginalPostId: 1 } })
          .toArray()
      : [],
    postIds.length
      ? db.postsBookmarks().find({ postId: { $in: postIds }, userId }, { projection: { postId: 1 } }).toArray()
      : [],
    authorIds.length
      ? db
          .followers()
          .find({ followerId: userId, followedId: { $in: authorIds } }, { projection: { followedId: 1 } })
          .toArray()
      : [],
  ]);

  const liked = new Set(likes.map((row) => row.postId));
  const shared = new Set(shares.map((row) => row.OriginalPostId));
  const bookmarked = new Set(bookmarks.map((row) => row.postId));
  const followed = new Set(follows.map((row) => row.followedId));

  for (const post of posts as unknown as Record<string, unknown>[]) {
    if (liked.has(post.PostID as string)) post.Liked = true;
    if (shared.has(post.PostID as string)) post.Shared = true;
    if (bookmarked.has(post.PostID as string)) post.Bookmarked = true;
    if (post.UserId !== userId && followed.has(post.UserId as string)) post.IsFollowing = true;
  }
}
