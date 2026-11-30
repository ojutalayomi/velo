import { ObjectId } from "mongodb";

import { DISCOVERABLE_USERS } from "@/lib/discoverableUsers";
import type { MongoDBClient } from "@/lib/mongodb";
import { createTtlCache } from "@/lib/ttlCache";

/**
 * "People to follow": the most-followed accounts the viewer does not follow yet.
 *
 * The top of that list is the same for everyone, so it is read once a minute (the first
 * TOP_PEOPLE accounts, in follower order, straight off the index) and each viewer's own
 * exclusions are applied to it in memory. Finding which of those few hundred accounts a viewer
 * follows or has blocked is two small queries limited to those ids, instead of loading the
 * viewer's whole follow list into a `$nin`. A viewer who follows so many of the top accounts that
 * the list runs out gets the full query, as before.
 */
export const TOP_PEOPLE = 300;
export const TOP_PEOPLE_TTL_MS = 60_000;

/** Exactly the fields the client-safe view of an account uses; never a password hash or token. */
export const PEOPLE_PROJECTION = {
  userId: 1,
  username: 1,
  name: 1,
  firstname: 1,
  lastname: 1,
  bio: 1,
  displayPicture: 1,
  coverPhoto: 1,
  website: 1,
  location: 1,
  followers: 1,
  following: 1,
  noOfUpdates: 1,
  isPrivate: 1,
  verified: 1,
  accountType: 1,
} as const;

export const PEOPLE_FILTER = { username: { $exists: true, $ne: "" }, ...DISCOVERABLE_USERS } as const;
const PEOPLE_ORDER = { followers: -1, _id: 1 } as const;

type PersonDoc = Record<string, unknown> & { _id: ObjectId };

let topPeople = createTtlCache<PersonDoc[]>(TOP_PEOPLE_TTL_MS, Date.now, 1);

/** For tests: forget the shared list. */
export function clearTopPeople(): void {
  topPeople = createTtlCache<PersonDoc[]>(TOP_PEOPLE_TTL_MS, Date.now, 1);
}

export const loadTopPeople = (db: MongoDBClient): Promise<PersonDoc[]> =>
  topPeople("top", async () =>
    (await db
      .users()
      .find({ ...PEOPLE_FILTER }, { projection: PEOPLE_PROJECTION })
      .sort({ ...PEOPLE_ORDER })
      .limit(TOP_PEOPLE)
      .toArray()) as unknown as PersonDoc[]
  );

/** Which of these accounts the viewer follows, or has blocked or been blocked by. Bounded by `ids`. */
async function excludedAmong(db: MongoDBClient, viewerId: string, ids: string[]): Promise<Set<string>> {
  const excluded = new Set<string>([viewerId]);
  const [following, blocks] = await Promise.all([
    db.followers().find({ followerId: viewerId, followedId: { $in: ids } }, { projection: { followedId: 1 } }).toArray(),
    db
      .blockedUsers()
      .find(
        {
          $or: [
            { blockerId: viewerId, blockedId: { $in: ids } },
            { blockedId: viewerId, blockerId: { $in: ids } },
          ],
        },
        { projection: { blockerId: 1, blockedId: 1 } }
      )
      .toArray(),
  ]);
  following.forEach((f) => excluded.add(String(f.followedId)));
  blocks.forEach((b) => {
    excluded.add(String(b.blockerId));
    excluded.add(String(b.blockedId));
  });
  return excluded;
}

/** The full query, for a viewer whose exclusions use up the shared top list. */
async function queryDirect(db: MongoDBClient, viewerId: string | null, skip: number, limit: number) {
  const excluded = new Set<string>();
  if (viewerId) {
    excluded.add(viewerId);
    const [following, blocks] = await Promise.all([
      db.followers().find({ followerId: viewerId }, { projection: { followedId: 1 } }).toArray(),
      db
        .blockedUsers()
        .find(
          { $or: [{ blockerId: viewerId }, { blockedId: viewerId }] },
          { projection: { blockerId: 1, blockedId: 1 } }
        )
        .toArray(),
    ]);
    following.forEach((f) => excluded.add(String(f.followedId)));
    blocks.forEach((b) => {
      excluded.add(String(b.blockerId));
      excluded.add(String(b.blockedId));
    });
  }
  const excludedIds = [...excluded].filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  const rows = (await db
    .users()
    .find(
      { ...PEOPLE_FILTER, ...(excludedIds.length ? { _id: { $nin: excludedIds } } : {}) },
      { projection: PEOPLE_PROJECTION }
    )
    .sort({ ...PEOPLE_ORDER })
    .skip(skip)
    .limit(limit + 1)
    .toArray()) as unknown as PersonDoc[];
  return { users: rows.slice(0, limit), hasMore: rows.length > limit };
}

export async function suggestPeople(
  db: MongoDBClient,
  viewerId: string | null,
  skip: number,
  limit: number
): Promise<{ users: PersonDoc[]; hasMore: boolean }> {
  const top = await loadTopPeople(db);
  const excluded = viewerId
    ? await excludedAmong(
        db,
        viewerId,
        top.map((user) => String(user._id))
      )
    : new Set<string>();
  const available = top.filter((user) => !excluded.has(String(user._id)));
  const covered = available.length >= skip + limit + 1 || top.length < TOP_PEOPLE;
  if (!covered) return queryDirect(db, viewerId, skip, limit);
  const page = available.slice(skip, skip + limit + 1);
  return { users: page.slice(0, limit), hasMore: page.length > limit };
}
