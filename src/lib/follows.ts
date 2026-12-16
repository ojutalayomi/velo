import { ObjectId } from "mongodb";

import type { MongoDBClient } from "@/lib/mongodb";

/**
 * Removes one follow and keeps both counters in step. Counters never go below zero, even if old
 * drift left them low. Returns whether there was a follow to remove, so two simultaneous calls
 * cannot both decrement.
 */
export async function removeFollow(db: MongoDBClient, followerId: string, followedId: string): Promise<boolean> {
  const removed = await db.followers().deleteOne({ followerId, followedId });
  if (!removed.deletedCount) return false;
  const users = db.users();
  const updates: Promise<unknown>[] = [];
  if (ObjectId.isValid(followedId)) {
    updates.push(users.updateOne({ _id: new ObjectId(followedId), followers: { $gt: 0 } }, { $inc: { followers: -1 } }));
  }
  if (ObjectId.isValid(followerId)) {
    updates.push(users.updateOne({ _id: new ObjectId(followerId), following: { $gt: 0 } }, { $inc: { following: -1 } }));
  }
  await Promise.all(updates);
  return true;
}

/** Ends the follow in both directions (used when one of them blocks the other). */
export async function removeFollowsBetween(db: MongoDBClient, a: string, b: string): Promise<void> {
  await Promise.all([
    removeFollow(db, a, b),
    removeFollow(db, b, a),
    // A request across a block has nothing to ask for any more.
    db.followRequests().deleteMany({ $or: [{ requesterId: a, targetId: b }, { requesterId: b, targetId: a }] }),
  ]);
}
