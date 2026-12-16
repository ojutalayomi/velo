import { ObjectId } from "mongodb";

import type { MongoDBClient } from "@/lib/mongodb";

/*
 * Private accounts. Someone with `Users.isPrivate` shows their posts (and comments, shares and
 * profile details) only to the people who follow them. Following a private account is a request
 * the owner approves (`lib/followRequests.ts`); people who already followed stay followers.
 *
 * The owner always sees their own things. Everyone else needs an active `Followers` row, and a
 * signed-out viewer never has one. Keep `velo-socket/src/lib/privateAccounts.ts` in step.
 */

const ACTIVE = { $or: [{ follow: { $exists: false } }, { follow: true as const }] };

/** The rule on its own, for tests and for places that already hold the facts. */
export function isHiddenByPrivacy(input: { isPrivate: boolean; authorId: string; viewerId?: string; follows: boolean }): boolean {
  if (!input.isPrivate) return false;
  if (input.viewerId && input.viewerId === input.authorId) return false;
  return !input.follows;
}

let indexReady: Promise<unknown> | null = null;
function ensureIndex(db: MongoDBClient) {
  // Only private accounts are listed, so the index holds just those.
  indexReady ??= db
    .users()
    .createIndex({ isPrivate: 1 }, { name: "private_accounts", partialFilterExpression: { isPrivate: true } })
    .catch((error) => {
      indexReady = null;
      console.error("Failed to create the private accounts index:", error);
    });
  return indexReady;
}

/**
 * Private accounts the viewer may not see the content of: every private account except the
 * viewer's own and those the viewer follows. Add it as `UserId: { $nin: ids }` to any list of posts.
 */
export async function getPrivateStrangerIds(db: MongoDBClient, viewerId?: string): Promise<string[]> {
  await ensureIndex(db);
  const privateRows = await db.users().find({ isPrivate: true }, { projection: { _id: 1 } }).toArray();
  if (privateRows.length === 0) return [];
  const privateIds = privateRows.map((row) => row._id.toString());
  if (!viewerId) return privateIds;

  const followed = await db
    .followers()
    .find({ followerId: viewerId, followedId: { $in: privateIds }, ...ACTIVE }, { projection: { followedId: 1 } })
    .toArray();
  const allowed = new Set([viewerId, ...followed.map((row) => row.followedId)]);
  return privateIds.filter((id) => !allowed.has(id));
}

/** Whether `viewerId` may see what `authorId` posts. One account, so one small lookup. */
export async function canViewerSeeAuthor(db: MongoDBClient, authorId: string, viewerId?: string): Promise<boolean> {
  if (!ObjectId.isValid(authorId)) return true;
  if (viewerId && viewerId === authorId) return true;
  const author = await db.users().findOne({ _id: new ObjectId(authorId) }, { projection: { isPrivate: 1 } });
  if (!author?.isPrivate) return true;
  if (!viewerId) return false;
  const follow = await db.followers().findOne({ followerId: viewerId, followedId: authorId, ...ACTIVE }, { projection: { _id: 1 } });
  return !!follow;
}

/**
 * Whether `senderId` may open a new DM with `otherId`. A private account is messaged by the people
 * it lets in: those who follow it, and those it follows itself (it reached out first). An existing
 * DM is not affected; this is only asked before one is made.
 */
export async function canStartDm(db: MongoDBClient, senderId: string, otherId: string): Promise<boolean> {
  if (!ObjectId.isValid(otherId)) return true;
  const other = await db.users().findOne({ _id: new ObjectId(otherId) }, { projection: { isPrivate: 1 } });
  if (!other?.isPrivate) return true;
  const link = await db.followers().findOne(
    {
      $and: [
        {
          $or: [
            { followerId: senderId, followedId: otherId },
            { followerId: otherId, followedId: senderId },
          ],
        },
        ACTIVE,
      ],
    },
    { projection: { _id: 1 } }
  );
  return !!link;
}
