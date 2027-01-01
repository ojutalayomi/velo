import type { Filter } from "mongodb";

import { hashSecret } from "@/lib/accountTokens";
import { MongoDBClient, TokensSchema } from "@/lib/mongodb";

/*
 * A session is a signed token in the `velo_12` cookie plus a row in `Tokens` made when it was
 * issued. The row holds only the SHA-256 of the token, so a copy of the database cannot be used to
 * sign in as anyone (the token is 256 bits of signature, so a plain hash is enough). The signature alone cannot be taken back (it stays valid for the whole session length, `SESSION_DAYS`), so a token only
 * works while its row exists: deleting the row ends the session. Sign-out, "remove this device",
 * a password reset and an admin suspension all work by deleting rows.
 *
 * Every authenticated request asks "is this session still there?", so a yes is remembered briefly.
 * The window is the longest a revoked session can keep working on another server instance; the
 * instance that did the revoking forgets at once.
 */
export const SESSION_CACHE_MS = 30_000;
/** "Last active" is written at most this often per session, so it costs a write every few minutes, not every request. */
export const LAST_ACTIVE_WRITE_MS = 5 * 60_000;

const known = new Map<string, { userId: string; at: number }>();
export const sessionKey = (token: string) => hashSecret(token);
const keyOf = sessionKey;

/** The hash a row is known by, whether it was stored hashed or is a legacy row with the raw token. */
export const rowKey = (row: Pick<TokensSchema, "tokenHash" | "token">): string =>
  row.tokenHash ?? (row.token ? sessionKey(row.token) : "");

/** Does this row belong to this token (hashed, or legacy raw)? */
export const isRowOf = (row: Pick<TokensSchema, "tokenHash" | "token">, token: string): boolean =>
  rowKey(row) === sessionKey(token);

/** A query for the row of a token. Legacy rows are found by the raw token until they are migrated. */
export const rowOf = (token: string) => ({ $or: [{ tokenHash: sessionKey(token) }, { token }] });

/** Replaces a legacy row's raw token with its hash. Used when one is met and by the migration script. */
export function legacyRowUpgrade(row: Pick<TokensSchema, "_id" | "token">) {
  return {
    // The raw token is in the filter so a row that changed in the meantime is left alone.
    filter: { _id: row._id, token: row.token },
    update: { $set: { tokenHash: sessionKey(row.token ?? "") }, $unset: { token: "" as const } },
  };
}

let indexesReady: Promise<unknown> | null = null;
function ensureIndexes(db: MongoDBClient) {
  indexesReady ??= Promise.all([
    db.tokens().createIndex({ tokenHash: 1 }, { name: "session_token_hash" }),
    // Legacy rows only. Drop this index once the migration has run everywhere.
    db.tokens().createIndex({ token: 1 }, { name: "session_token" }),
    db.tokens().createIndex({ userId: 1 }, { name: "session_user" }),
    db.tokens().createIndex({ actorId: 1 }, { name: "session_actor", sparse: true }),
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
    const row = await db.tokens().findOne({ ...rowOf(token), userId }, { projection: { _id: 1, token: 1, lastActiveAt: 1, actorId: 1, parentHash: 1 } });
    if (!row) {
      known.delete(key);
      return false;
    }
    if (row.actorId && !(await teamSessionHolds(db, { ...row, userId }))) {
      await db.tokens().deleteOne({ _id: row._id });
      known.delete(key);
      return false;
    }
    if (row.token) {
      // A row from before hashing: swap the raw token for its hash now, so it does not wait for the script.
      const { filter, update } = legacyRowUpgrade({ _id: row._id, token: row.token });
      await db.tokens().updateOne(filter, update).catch((error) => console.error("Could not hash a session token:", error));
    }
    known.set(key, { userId, at: Date.now() });
    if (!row.lastActiveAt || Date.now() - Date.parse(row.lastActiveAt) > LAST_ACTIVE_WRITE_MS) {
      // Best effort and not waited for: a failure only leaves "last active" a little stale.
      db.tokens()
        .updateOne({ _id: row._id }, { $set: { lastActiveAt: new Date().toISOString() } })
        .catch((error) => console.error("Could not record session activity:", error));
      // Same cadence: an email change whose 24 hour hold is over applies while its owner is active.
      // Imported when needed because `emailChange` itself uses this file (it ends sessions).
      import("@/lib/emailChange")
        .then((m) => m.applyDueEmailChanges({ userId }))
        .catch((error) => console.error("Could not check for a due email change:", error));
    }
    return true;
  } catch (error) {
    console.error("Session check failed:", error);
    return true;
  }
}

/** A team session lives only as long as the member's own session it came from, and their membership. */
async function teamSessionHolds(db: MongoDBClient, row: Pick<TokensSchema, "userId" | "actorId" | "parentHash">): Promise<boolean> {
  const { teamAccess } = await import("@/lib/teamAccessState");
  const [parent, access] = await Promise.all([
    db.tokens().findOne({ tokenHash: row.parentHash, userId: row.actorId }, { projection: { _id: 1 } }),
    teamAccess(row.userId, row.actorId as string),
  ]);
  return parent !== null && access !== null;
}

/** Ends the team sessions a filter finds, wherever they are open. Each belongs to some organization. */
export async function endTeamSessions(filter: Filter<TokensSchema>): Promise<void> {
  const db = await new MongoDBClient().init();
  const rows = await db.tokens().find({ $and: [{ actorId: { $exists: true } }, filter] }).toArray();
  if (rows.length === 0) return;
  await db.tokens().deleteMany({ _id: { $in: rows.map((row) => row._id) } });
  rows.forEach(forgetSessionRow);
  const { closeUserSockets } = await import("@/lib/socket");
  await Promise.all(rows.map((row) => closeUserSockets(row.userId, { sid: rowKey(row) })));
}

/** Stop trusting one token on this instance (after its row was deleted). */
export function forgetSession(token: string) {
  known.delete(keyOf(token));
}

/** The same, for a row seen in the database (only its hash is known). */
export function forgetSessionRow(row: Pick<TokensSchema, "tokenHash" | "token">) {
  known.delete(rowKey(row));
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
  // The device that asked is matched both ways: hashed, or a legacy row that still has the raw token.
  const filter = options.exceptToken
    ? { userId, tokenHash: { $ne: sessionKey(options.exceptToken) }, token: { $ne: options.exceptToken } }
    : { userId };
  const { deletedCount } = await db.tokens().deleteMany(filter);
  forgetUserSessions(userId);
  // Organizations this person was switched to from the sessions that just ended.
  await endTeamSessions({
    actorId: userId,
    ...(options.exceptToken ? { parentHash: { $ne: sessionKey(options.exceptToken) } } : {}),
  }).catch((error) => console.error("Could not end team sessions:", error));
  if (options.exceptToken) {
    // The device that asked stays signed in: keep trusting it.
    known.set(keyOf(options.exceptToken), { userId, at: Date.now() });
  }
  // Close the connections that belonged to the sessions just ended; the device that asked keeps its own.
  // Loaded here, not at the top: this file is also used by the proxy, which has no use for the socket client.
  const { closeUserSockets } = await import("@/lib/socket");
  if (options.exceptToken) await closeUserSockets(userId, { exceptSid: sessionKey(options.exceptToken) });
  else await closeUserSockets(userId);
  return deletedCount;
}
