import type { MongoDBClient } from "@/lib/mongodb";
import { canViewerSeeAuthor, getPrivateStrangerIds } from "@/lib/privateAccounts";
import { canViewPost, readableFilter } from "@/lib/postVisibility";

const ACTIVE = { $or: [{ follow: { $exists: false } }, { follow: true as const }] };

/** Accounts that follow `userId` and that `userId` follows back: "friends". */
export async function getMutualIds(db: MongoDBClient, userId: string): Promise<string[]> {
  const following = await db
    .followers()
    .find({ followerId: userId, ...ACTIVE }, { projection: { followedId: 1 } })
    .toArray();
  const followedIds = following.map((doc) => doc.followedId);
  if (followedIds.length === 0) return [];
  const back = await db
    .followers()
    .find({ followedId: userId, followerId: { $in: followedIds }, ...ACTIVE }, { projection: { followerId: 1 } })
    .toArray();
  return back.map((doc) => doc.followerId);
}

/** The clause that keeps a list of posts to those the viewer may read (published, and visible to them). */
export async function readablePostsFilter(db: MongoDBClient, viewerId?: string, prefix = "") {
  const [mutualIds, privateStrangers] = await Promise.all([
    viewerId ? getMutualIds(db, viewerId) : Promise.resolve([] as string[]),
    getPrivateStrangerIds(db, viewerId),
  ]);
  return readableFilter(viewerId, mutualIds, prefix, privateStrangers);
}

/** Whether one post can be read by the viewer. Unpublished posts are only the author's. */
export async function canViewerReadPost(
  db: MongoDBClient,
  post: { Visibility?: unknown; UserId?: unknown; scheduledFor?: unknown },
  viewerId?: string
): Promise<boolean> {
  const own = !!viewerId && post.UserId === viewerId;
  if (post.scheduledFor && !own) return false;
  if (own) return true;
  // A private account's posts (and replies) are for the people who follow it.
  if (typeof post.UserId === "string" && !(await canViewerSeeAuthor(db, post.UserId, viewerId))) return false;
  const restricted = post.Visibility === "friends" || post.Visibility === "me";
  if (!restricted) return true;
  if (!viewerId || typeof post.UserId !== "string") return false;
  const mutual = post.Visibility === "friends" && (await getMutualIds(db, viewerId)).includes(post.UserId);
  return canViewPost(post, viewerId, mutual);
}

type PostLike = {
  Visibility?: unknown;
  UserId?: unknown;
  scheduledFor?: unknown;
  ParentId?: unknown;
  Type?: unknown;
  hidden?: unknown;
};

async function findPostAnywhere(db: MongoDBClient, postId: string): Promise<PostLike | null> {
  return (
    (await db.posts().findOne({ PostID: postId })) ||
    (await db.postsShares().findOne({ PostID: postId })) ||
    (await db.postsComments().findOne({ PostID: postId }))
  );
}

/**
 * Like `canViewerReadPost`, but a reply is only readable when the post it answers (and that post's
 * own parents) are too, so a restricted post can't be read through its comments.
 */
export async function canViewerReadThread(db: MongoDBClient, post: PostLike, viewerId?: string): Promise<boolean> {
  let current: PostLike | null = post;
  for (let depth = 0; current && depth < 8; depth++) {
    if (!(await canViewerReadPost(db, current, viewerId))) return false;
    const parentId: unknown = current.Type === "comment" ? current.ParentId : "";
    if (typeof parentId !== "string" || !parentId) return true;
    current = await findPostAnywhere(db, parentId);
  }
  return true;
}

/** `canViewerReadThread` for a post known only by id. A post that doesn't exist reads as not readable. */
export async function canViewerReadPostId(db: MongoDBClient, postId: string, viewerId?: string): Promise<boolean> {
  const post = await findPostAnywhere(db, postId);
  return !!post && (await canViewerReadThread(db, post, viewerId));
}

/**
 * The post (or reply or quote) with this id if it exists, an admin has not hidden it and the viewer
 * may read its whole thread; otherwise null. One lookup answers all three questions, where asking
 * `canViewerReadPostId` and `isPostHidden` separately read the same post twice.
 */
export async function loadPostForViewer(db: MongoDBClient, postId: string, viewerId?: string): Promise<PostLike | null> {
  const post = await findPostAnywhere(db, postId);
  if (!post || post.hidden === true) return null;
  return (await canViewerReadThread(db, post, viewerId)) ? post : null;
}

/** Whether an admin has hidden this post, reply or quote. Hidden content reads as if it were gone. */
export async function isPostHidden(db: MongoDBClient, postId: string): Promise<boolean> {
  const filter = { PostID: postId, hidden: true };
  const options = { projection: { _id: 1 } };
  return !!(
    (await db.posts().findOne(filter, options)) ||
    (await db.postsComments().findOne(filter, options)) ||
    (await db.postsShares().findOne(filter, options))
  );
}
