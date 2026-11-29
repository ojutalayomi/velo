import type { MongoDBClient } from "@/lib/mongodb";
import { canViewerReadThread } from "@/lib/postAudience";
import type { PollData } from "@/lib/polls";

/**
 * The poll on a post, only if the viewer may read that post. A poll on a friends-only or private
 * post, a scheduled post, or one an admin hid, reads as if it did not exist: the post's id alone
 * must not be enough to see its results or cast a vote.
 */
export async function loadPostPoll(db: MongoDBClient, postId: string, viewerId: string): Promise<PollData | null> {
  const post = await db.posts().findOne({ PostID: postId });
  if (!post?.Poll || (post as { hidden?: boolean }).hidden === true) return null;
  if (!(await canViewerReadThread(db, post, viewerId))) return null;
  return post.Poll as PollData;
}
