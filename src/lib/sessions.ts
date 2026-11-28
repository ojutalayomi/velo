import { createHash } from "node:crypto";

import { MongoDBClient } from "@/lib/mongodb";
import { closeUserSockets } from "@/lib/socket";

/*
 * A session is a signed token in the `velo_12` cookie plus a row in `Tokens` made when it was
 * issued. The signature alone cannot be taken back (it stays valid for 15 days), so a token only
 * works while its row exists: deleting the row ends the session. Sign-out, "remove this device",
 * a password reset and an admin suspension all work by deleting rows.
 *
 * Every authenticated request asks "is this session still there?", so a yes is remembered briefly.
 * The window is the longest a revoked session can keep working on another server instance; the
 * instance that did the revoking forgets at once.
 */
export const SESSION_CACHE_MS = 30_000;

const known = new Map<string, { userId: string; at: number }>();
const keyOf = (token: string) => createHash("sha256").update(token).digest("hex");

let indexesReady: Promise<unknown> | null = null;
function ensureIndexes(db: MongoDBClient) {
  indexesReady ??= Promise.all([
    db.tokens().createIndex({ token: 1 }, { name: "session_token" }),
    db.tokens().createIndex({ userId: 1 }, { name: "session_user" }),
  ]).catch((error) => {
    indexesReady = null;
    console.error("Failed to create session indexes:", error);
  });
  return indexesReady;
}

/**
 * Whether this token's session row still exists for this user. If the database cannot be reached
 * the answer is "yes", like the suspension check: an outage must not sign everyone out.
 */
export async function isSessionActive(token: string, userId: string): Promise<boolean> {
  const key = keyOf(token);
  const hit = known.get(key);
  if (hit && hit.userId === userId && Date.now() - hit.at < SESSION_CACHE_MS) return true;
  try {
    const db = await new MongoDBClient().init();
    await ensureIndexes(db);
    const row = await db.tokens().findOne({ token, userId }, { projection: { _id: 1 } });
    if (!row) {
      known.delete(key);
      return false;
    }
    known.set(key, { userId, at: Date.now() });
    return true;
  } catch (error) {
    console.error("Session check failed:", error);
    return true;
  }
}

/** Stop trusting one token on this instance (after its row was deleted). */
export function forgetSession(token: string) {
  known.delete(keyOf(token));
}

export function forgetUserSessions(userId: string) {
  for (const [key, entry] of known) if (entry.userId === userId) known.delete(key);
}

export function clearSessionCache() {
  known.clear();
}

/**
 * Ends every session of a user (or every one but the current device), then closes their live
 * sockets. Returns how many sessions were ended.
 */
export async function revokeUserSessions(userId: string, options: { exceptToken?: string } = {}): Promise<number> {
  const db = await new MongoDBClient().init();
  const filter = options.exceptToken ? { userId, token: { $ne: options.exceptToken } } : { userId };
  const { deletedCount } = await db.tokens().deleteMany(filter);
  forgetUserSessions(userId);
  if (options.exceptToken) {
    // The device that asked stays signed in: keep trusting it.
    known.set(keyOf(options.exceptToken), { userId, at: Date.now() });
  }
  await closeUserSockets(userId);
  return deletedCount;
}
