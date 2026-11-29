import { ObjectId } from "mongodb";

import type { MongoDBClient } from "@/lib/mongodb";

/**
 * Which accounts may appear in lists a stranger can browse (search, suggestions, avatar rows):
 * a sign-up that was never confirmed is not a person yet, and a suspended account is locked out.
 * Accounts from before the confirmation flag existed have no value, and only an explicit value
 * excludes, like everywhere else.
 */
export const DISCOVERABLE_USERS = { suspended: { $ne: true }, isEmailConfirmed: { $ne: false } } as const;

/** Everyone this viewer has blocked or been blocked by: neither side should see the other in a list. */
export async function blockedEitherWay(db: MongoDBClient, viewerId: string): Promise<string[]> {
  const rows = await db
    .blockedUsers()
    .find({ $or: [{ blockerId: viewerId }, { blockedId: viewerId }] }, { projection: { _id: 0, blockerId: 1, blockedId: 1 } })
    .toArray();
  return [...new Set(rows.flatMap((r) => [r.blockerId, r.blockedId]).filter((id) => id !== viewerId))];
}

/** `_id` filter that drops these users; empty when there is nobody to drop. Ids that are not ObjectIds are ignored. */
export function excludeUserIds(ids: string[]): Record<string, unknown> {
  const valid = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  return valid.length ? { _id: { $nin: valid } } : {};
}
