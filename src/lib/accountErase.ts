import { ObjectId, type Collection, type Db, type Document } from "mongodb";

import { deleteChatCompletely } from "@/lib/chatDeletion";
import { deleteBucketObjects, deleteChatObjects } from "@/lib/chatFiles";
import { remainingAdmins } from "@/lib/chatMembership";
import { DELETED_USER_NAME } from "@/lib/senderProfile";
import type { MongoDBClient } from "@/lib/mongodb";
import { revokeUserSessions } from "@/lib/sessions";
import { mediaKeyOwner, STATUS_MEDIA_BUCKET, statusMediaKey } from "@/lib/statusMedia";
import { clearSuspensionCache } from "@/lib/suspension";
import { BUCKETNAME } from "@/lib/types/s3";

const BATCH = 500;
const POSTS = ["Posts", "Posts_Shares", "Posts_Comments"] as const;

/**
 * Removes an account and what belongs to it. Every step can be repeated, so a run that stops half
 * way is finished by the next one; the `Users` row goes last, because it says who this was.
 *
 * Kept on purpose: messages in other people's chats (their sender no longer exists, so they read
 * "Deleted user"), payment records, reports and the admin log. They hold only the account's id.
 */
export async function eraseAccount(client: MongoDBClient, userId: string): Promise<void> {
  const db = await client.getDb();
  const _id = new ObjectId(userId);
  const user = await db.collection("Users").findOne({ _id });

  // Out first, so nothing new is made while the rest is removed.
  await db.collection("Users").updateOne({ _id }, { $set: { suspended: true } });
  clearSuspensionCache(userId);
  await revokeUserSessions(userId);

  // Files before the rows that name them: if storage fails, the next run still knows what to remove.
  await removePostMedia(db, userId);
  if (user) await removeProfilePictures(user, userId);

  await removePosts(db, userId);
  await removeStatuses(db, userId);
  await removeReactions(db, userId);
  await removeFollows(db, userId);
  await leaveChats(client, userId);
  await removeRecords(db, userId);

  await db.collection("Users").deleteOne({ _id });
}

/**
 * Deletes the rows matching `filter`, a batch at a time. `before` removes what hangs off them (safe to
 * repeat); `after` settles counters, once the rows are gone, so a repeated run never counts twice.
 */
async function drain(
  rows: Collection,
  filter: Document,
  projection: Document,
  steps: { before?: (batch: Document[]) => Promise<unknown>; after?: (batch: Document[]) => Promise<unknown> }
) {
  for (;;) {
    const batch = await rows.find(filter, { projection }).limit(BATCH).toArray();
    if (batch.length === 0) return;
    await steps.before?.(batch);
    await rows.deleteMany({ _id: { $in: batch.map((row) => row._id) } });
    await steps.after?.(batch);
  }
}

/** Takes the removed rows off a counter of the posts they were on, wherever those posts are stored. */
async function lowerCounts(db: Db, postIds: unknown[], field: string) {
  const counts = new Map<string, number>();
  for (const id of postIds) if (typeof id === "string" && id) counts.set(id, (counts.get(id) ?? 0) + 1);
  if (counts.size === 0) return;
  const writes = [...counts].map(([PostID, count]) => ({
    updateOne: {
      filter: { PostID, [field]: { $gt: 0 } },
      update: [{ $set: { [field]: { $max: [0, { $subtract: [`$${field}`, count] }] } } }],
    },
  }));
  for (const name of POSTS) await db.collection(name).bulkWrite(writes, { ordered: false });
}

/** The person's own uploads on their posts and statuses, unless someone else still shows one. */
async function removePostMedia(db: Db, userId: string) {
  const mine = { UserId: userId };
  const links = new Map<string, string>();
  const add = (link: unknown, isStatus = false) => {
    const key = statusMediaKey(link);
    if (!key) return;
    // A copy the server made for a status names no owner, but a status is the only thing that has one.
    if (mediaKeyOwner(key) === userId.toLowerCase() || (isStatus && key.startsWith("status-forward/"))) links.set(link as string, key);
  };
  for (const name of POSTS) {
    for await (const post of db.collection(name).find(mine, { projection: { Image: 1, Thumbnail: 1 } })) {
      for (const link of [...(Array.isArray(post.Image) ? post.Image : []), post.Thumbnail]) add(link);
    }
  }
  for await (const status of db.collection("Statuses").find({ userId }, { projection: { mediaUrl: 1 } })) add(status.mediaUrl, true);

  const all = [...links.keys()];
  for (let i = 0; i < all.length; i += BATCH) {
    const batch = all.slice(i, i + BATCH);
    const shown = { UserId: { $ne: userId }, $or: [{ Image: { $in: batch } }, { Thumbnail: { $in: batch } }] };
    const kept = new Set<unknown>();
    for (const name of POSTS) {
      for await (const post of db.collection(name).find(shown, { projection: { Image: 1, Thumbnail: 1 } })) {
        for (const link of [...(Array.isArray(post.Image) ? post.Image : []), post.Thumbnail]) kept.add(link);
      }
    }
    for await (const status of db.collection("Statuses").find({ userId: { $ne: userId }, mediaUrl: { $in: batch } })) kept.add(status.mediaUrl);
    const keys = batch.filter((link) => !kept.has(link)).map((link) => links.get(link) as string);
    if (keys.length > 0) await deleteBucketObjects(STATUS_MEDIA_BUCKET, keys);
  }
}

async function removeProfilePictures(user: Document, userId: string) {
  for (const [bucket, link] of [[BUCKETNAME.PROFILE, user.displayPicture], [BUCKETNAME.BANNER, user.coverPhoto]] as const) {
    if (typeof link !== "string" || !link.startsWith(`https://${bucket}.s3`)) continue;
    let key = "";
    try {
      key = decodeURIComponent(new URL(link).pathname.slice(1));
    } catch {
      continue;
    }
    if (mediaKeyOwner(key) === userId.toLowerCase()) await deleteBucketObjects(bucket, [key]);
  }
}

/** Their posts, quotes, reposts and comments, with everything that hangs off each one. */
async function removePosts(db: Db, userId: string) {
  for (const name of POSTS) {
    await drain(db.collection(name), { UserId: userId }, { PostID: 1, ParentId: 1, OriginalPostId: 1 }, {
      before: (batch) => {
        const ids = batch.map((post) => String(post.PostID));
        return Promise.all([
          db.collection("Posts_Likes").deleteMany({ postId: { $in: ids } }),
          db.collection("Posts_Bookmarks").deleteMany({ postId: { $in: ids } }),
          db.collection("Posts_Shares").deleteMany({ OriginalPostId: { $in: ids } }),
          db.collection("Posts_Comments").deleteMany({ ParentId: { $in: ids } }),
          db.collection("Poll_Votes").deleteMany({ targetType: "post", targetId: { $in: ids } }),
          db.collection("Post_Analytics").deleteMany({ postId: { $in: ids } }),
          db.collection("Notifications").deleteMany({ targetType: { $in: ["post", "comment"] }, targetId: { $in: ids } }),
        ]);
      },
      after: async (batch) => {
        if (name === "Posts_Comments") await lowerCounts(db, batch.map((post) => post.ParentId), "NoOfComment");
        if (name === "Posts_Shares") await lowerCounts(db, batch.map((post) => post.OriginalPostId), "NoOfShares");
      },
    });
  }
}

async function removeStatuses(db: Db, userId: string) {
  await Promise.all([
    db.collection("Status_Viewers").deleteMany({ $or: [{ ownerId: userId }, { viewerId: userId }] }),
    db.collection("Status_Likes").deleteMany({ $or: [{ ownerId: userId }, { userId }] }),
    db.collection("Statuses").deleteMany({ userId }),
  ]);
}

/** Likes, bookmarks and votes they left on other people's posts. */
async function removeReactions(db: Db, userId: string) {
  for (const [name, field] of [["Posts_Likes", "NoOfLikes"], ["Posts_Bookmarks", "NoOfBookmarks"]] as const) {
    await drain(db.collection(name), { userId }, { postId: 1 }, { after: (batch) => lowerCounts(db, batch.map((row) => row.postId), field) });
  }
  await db.collection("Poll_Votes").deleteMany({ userId });
  await db.collection("Post_Analytics").updateMany({ userId }, { $unset: { userId: "" } });
}

async function removeFollows(db: Db, userId: string) {
  const lower = async (ids: unknown[], field: "followers" | "following") => {
    const valid = ids.filter((id): id is string => typeof id === "string" && ObjectId.isValid(id)).map((id) => new ObjectId(id));
    await db.collection("Users").updateMany({ _id: { $in: valid }, [field]: { $gt: 0 } }, { $inc: { [field]: -1 } });
  };
  const rows = db.collection("Followers");
  await drain(rows, { followerId: userId }, { followedId: 1 }, { after: (batch) => lower(batch.map((row) => row.followedId), "followers") });
  await drain(rows, { followedId: userId }, { followerId: 1 }, { after: (batch) => lower(batch.map((row) => row.followerId), "following") });
  await db.collection("Follow_Requests").deleteMany({ $or: [{ requesterId: userId }, { targetId: userId }] });
}

/** Groups go on without them; a one-to-one chat stays with the other person, unless they are gone too. */
async function leaveChats(client: MongoDBClient, userId: string) {
  const db = await client.getDb();
  const members = db.collection("Chat_Participants");
  const files = { deleteObjects: deleteChatObjects };

  for (const { chatId } of await members.find({ userId }, { projection: { chatId: 1 } }).toArray()) {
    if (!ObjectId.isValid(chatId)) continue;
    const chat = await db.collection("Chats").findOne({ _id: new ObjectId(chatId) });
    const others = (await members.find({ chatId, userId: { $ne: userId } }).toArray()) as unknown as { _id: unknown; userId: string }[];
    const someoneLeft =
      others.length > 0 &&
      (await db.collection("Users").countDocuments({
        _id: { $in: others.filter((row) => ObjectId.isValid(row.userId)).map((row) => new ObjectId(row.userId)) },
      })) > 0;

    if (!someoneLeft) {
      await deleteChatCompletely(client, chatId, files);
    } else if (chat?.chatType === "DM") {
      // Their row stays (a chat between two people needs both), with nothing personal on it.
      await db.collection("Chats").updateOne({ _id: chat._id }, { $set: { [`name.${userId}`]: DELETED_USER_NAME } });
      await members.updateOne({ chatId, userId }, { $set: { displayPicture: "", unreadCount: 0 } });
    } else {
      if (chat) {
        const adminIds = remainingAdmins(others, Array.isArray(chat.adminIds) ? chat.adminIds : []);
        await db.collection("Chats").updateOne({ _id: chat._id }, { $set: { adminIds } });
      }
      await members.deleteOne({ chatId, userId });
    }
  }

  // Old messages carry a copy of the sender's profile; new ones only the id.
  await db.collection("Chat_Messages").updateMany(
    { "sender.id": userId },
    { $unset: { "sender.name": "", "sender.username": "", "sender.displayPicture": "", "sender.verified": "" } }
  );
  await db.collection("Chat_Reactions").deleteMany({ userId });
  await db.collection("Chat_Read_Receipts").deleteMany({ userId });
}

/** Everything else kept under the account's id. */
async function removeRecords(db: Db, userId: string) {
  const byUser = [
    "User_Settings", "Push_Subscriptions", "Support_Tickets", "User_Feedback", "Tokens", "passkey_challenges",
    "Verifications", "Verification_Requests",
  ];
  await Promise.all([
    ...byUser.map((name) => db.collection(name).deleteMany({ userId })),
    ...["Two_Factor", "Email_Changes", "Account_Deletion_Codes"].map((name) => db.collection(name).deleteOne({ _id: userId as never })),
    db.collection("Notifications").deleteMany({ $or: [{ userId }, { actorId: userId }] }),
    db.collection("Team_Members").deleteMany({ $or: [{ userId }, { orgId: userId }] }),
    db.collection("Team_Activity").deleteMany({ $or: [{ actorId: userId }, { orgId: userId }, { ref: userId }] }),
    db.collection("Teams").deleteOne({ _id: userId as never }),
    db.collection("Affiliations").deleteMany({ $or: [{ userId }, { orgId: userId }] }),
    db.collection("Blocked_Users").deleteMany({ $or: [{ blockerId: userId }, { blockedId: userId }] }),
    db.collection("Muted_Users").deleteMany({ $or: [{ muterId: userId }, { mutedId: userId }] }),
  ]);
}
