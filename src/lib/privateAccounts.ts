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

/** Profile details a private account keeps from people it hasn't let in. */
export const PRIVATE_HIDDEN_FIELDS = ["bio", "coverPhoto", "website", "location", "dob"] as const;

/**
 * A person as listed somewhere (suggestions, followers, search): for a private account the viewer
 * doesn't follow, the details above are dropped and `canViewContent: false` says why. Anyone else
 * comes back unchanged.
 */
export function redactPrivateRow<T extends { _id?: unknown; isPrivate?: boolean }>(
  row: T,
  viewerId: string | undefined,
  follows: boolean
): T {
  if (!isHiddenByPrivacy({ isPrivate: !!row.isPrivate, authorId: String(row._id), viewerId, follows })) return row;
  const copy: Record<string, unknown> = { ...row, canViewContent: false };
  for (const field of PRIVATE_HIDDEN_FIELDS) delete copy[field];
  return copy as T;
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

/**
 * Of these accounts, the private ones `adderId` may not put into a group: the same people who may
 * not start a DM with them (neither follows the other). Returns their usernames for the message.
 */
export async function privateAccountsOutOfReach(
  db: MongoDBClient,
  adderId: string,
  candidateIds: string[]
): Promise<{ id: string; username: string }[]> {
  const ids = candidateIds.filter((id) => id !== adderId && ObjectId.isValid(id));
  if (ids.length === 0) return [];
  const privateUsers = await db
    .users()
    .find({ _id: { $in: ids.map((id) => new ObjectId(id)) }, isPrivate: true }, { projection: { username: 1 } })
    .toArray();
  if (privateUsers.length === 0) return [];
  const privateIds = privateUsers.map((user) => user._id.toString());

  const links = await db
    .followers()
    .find(
      {
        $and: [
          {
            $or: [
              { followerId: adderId, followedId: { $in: privateIds } },
              { followedId: adderId, followerId: { $in: privateIds } },
            ],
          },
          ACTIVE,
        ],
      },
      { projection: { followerId: 1, followedId: 1 } }
    )
    .toArray();
  const reachable = new Set(links.flatMap((row) => [row.followerId, row.followedId]));
  return privateUsers
    .filter((user) => !reachable.has(user._id.toString()))
    .map((user) => ({ id: user._id.toString(), username: String(user.username ?? "") }));
}

/** "You can't add @a and @b to a group: their accounts are private." */
export function privateAddMessage(blocked: { username: string }[]): string {
  const names = blocked.map((user) => `@${user.username}`);
  const list = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `You can't add ${list} to a group. Their ${names.length === 1 ? "account is" : "accounts are"} private.`;
}
