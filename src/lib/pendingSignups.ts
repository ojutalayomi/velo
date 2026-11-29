import type { Document } from "mongodb";

import { deleteChatCompletely } from "@/lib/chatDeletion";
import type { MongoDBClient } from "@/lib/mongodb";

/**
 * A sign-up that was never confirmed holds a username (usernames are profile URLs). Without a limit
 * anyone could park a name by typing an address they do not own. After this long an unconfirmed
 * sign-up no longer holds its name: the next person who asks for it gets it, and the old one is
 * removed. The owner of that address can sign up again.
 */
export const PENDING_SIGNUP_TTL_MS = 24 * 60 * 60 * 1000;

type Pending = { isEmailConfirmed?: unknown; time?: unknown };

/** Only an explicit `false` is unconfirmed, and only a readable creation time can make it stale. */
export function isStalePendingSignup(user: Pending, now = Date.now()): boolean {
  if (user.isEmailConfirmed !== false) return false;
  const created = typeof user.time === "string" ? Date.parse(user.time) : NaN;
  return Number.isFinite(created) && now - created > PENDING_SIGNUP_TTL_MS;
}

/** Removes an unconfirmed account and the personal chat made for it. Confirmed accounts are never touched. */
export async function purgePendingSignup(db: MongoDBClient, user: { _id: unknown }): Promise<boolean> {
  const id = String(user._id);
  const removed = await db.users().deleteOne({ _id: user._id as never, isEmailConfirmed: false });
  if (removed.deletedCount !== 1) return false;
  const chats = await db.chatParticipants().find({ userId: id, chatType: "Personal" }, { projection: { chatId: 1 } }).toArray();
  for (const { chatId } of chats) await deleteChatCompletely(db, chatId);
  return true;
}

/** For the cleanup script: every stale unconfirmed account. */
export async function stalePendingSignups(db: MongoDBClient, now = Date.now()): Promise<(Document & { _id: unknown })[]> {
  const cutoff = new Date(now - PENDING_SIGNUP_TTL_MS).toISOString();
  return db.users().find({ isEmailConfirmed: false, time: { $lt: cutoff } }, { projection: { _id: 1, email: 1, username: 1, time: 1 } }).toArray();
}
