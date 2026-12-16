import { ObjectId } from "mongodb";

import type { MongoDBClient } from "@/lib/mongodb";

/*
 * Follow requests for private accounts. A request lives in `Follow_Requests` until the owner
 * accepts it (a `Followers` row is made and both counters move), rejects it, or the requester
 * cancels. Blocking either way, or the owner going public, also settles them (see `follows.ts`
 * and `acceptAllRequests`).
 */

let indexReady: Promise<unknown> | null = null;
function ensureIndexes(db: MongoDBClient) {
  indexReady ??= Promise.all([
    db.followRequests().createIndex({ requesterId: 1, targetId: 1 }, { unique: true, name: "unique_follow_request" }),
    db.followRequests().createIndex({ targetId: 1, time: -1 }, { name: "requests_for_target" }),
  ]).catch((error) => {
    indexReady = null;
    console.error("Failed to create follow request indexes:", error);
  });
  return indexReady;
}

/** Makes a follow and moves both counters, once: a second call for the same pair does nothing. */
export async function addFollow(db: MongoDBClient, followerId: string, followedId: string, time: string): Promise<boolean> {
  const result = await db
    .followers()
    .updateOne({ followerId, followedId }, { $setOnInsert: { followerId, followedId, time } }, { upsert: true });
  if (!result.upsertedCount) return false;
  const users = db.users();
  await Promise.all([
    ObjectId.isValid(followedId) ? users.updateOne({ _id: new ObjectId(followedId) }, { $inc: { followers: 1 } }) : null,
    ObjectId.isValid(followerId) ? users.updateOne({ _id: new ObjectId(followerId) }, { $inc: { following: 1 } }) : null,
  ]);
  return true;
}

/** Asks to follow. Returns false when the request was already waiting. */
export async function createRequest(db: MongoDBClient, requesterId: string, targetId: string, time: string): Promise<boolean> {
  await ensureIndexes(db);
  const result = await db
    .followRequests()
    .updateOne({ requesterId, targetId }, { $setOnInsert: { requesterId, targetId, time } }, { upsert: true });
  return !!result.upsertedCount;
}

/** Which of these accounts has the viewer asked to follow and not yet been answered by? One query. */
export async function getRequestedIds(db: MongoDBClient, requesterId: string | undefined, targetIds: string[]): Promise<Set<string>> {
  if (!requesterId || targetIds.length === 0) return new Set();
  const rows = await db
    .followRequests()
    .find({ requesterId, targetId: { $in: targetIds } }, { projection: { targetId: 1 } })
    .toArray();
  return new Set(rows.map((row) => row.targetId));
}

export async function hasRequest(db: MongoDBClient, requesterId: string, targetId: string): Promise<boolean> {
  return !!(await db.followRequests().findOne({ requesterId, targetId }, { projection: { _id: 1 } }));
}

/** Takes a request back (by the requester) or turns it down (by the owner). True if there was one. */
export async function deleteRequest(db: MongoDBClient, requesterId: string, targetId: string): Promise<boolean> {
  const result = await db.followRequests().deleteOne({ requesterId, targetId });
  return result.deletedCount > 0;
}

/** Approves a waiting request. True only for the call that really turned it into a follow. */
export async function acceptRequest(db: MongoDBClient, requesterId: string, targetId: string, time: string): Promise<boolean> {
  if (!(await deleteRequest(db, requesterId, targetId))) return false;
  await addFollow(db, requesterId, targetId, time);
  return true;
}

/** When an account goes public there is nothing left to approve: everyone waiting now follows. */
export async function acceptAllRequests(db: MongoDBClient, targetId: string, time: string): Promise<string[]> {
  const waiting = await db.followRequests().find({ targetId }, { projection: { requesterId: 1 } }).toArray();
  const accepted: string[] = [];
  for (const row of waiting) {
    if (await acceptRequest(db, row.requesterId, targetId, time)) accepted.push(row.requesterId);
  }
  return accepted;
}

export async function listRequests(db: MongoDBClient, targetId: string, skip: number, limit: number) {
  await ensureIndexes(db);
  return db.followRequests().find({ targetId }).sort({ time: -1 }).skip(skip).limit(limit).toArray();
}

export async function countRequests(db: MongoDBClient, targetId: string): Promise<number> {
  return db.followRequests().countDocuments({ targetId });
}
