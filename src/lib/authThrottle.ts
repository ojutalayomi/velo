import { createHmac } from "node:crypto";

import type { Db } from "mongodb";

/**
 * Attempt limits for sign-in, kept in MongoDB so every serverless instance shares one count (the
 * in-memory limiter in `rateLimit.ts` only sees the requests that reach its own instance).
 *
 * Each rule is a fixed window. Windows expire on their own through a TTL index, and the stored key
 * is an HMAC, so no address or username sits in the database in the clear.
 */

const COLLECTION = "Auth_Throttle";

export type ThrottleRule = {
  name: string;
  /** What is being counted: an address, an account, or both. Hashed before storage. */
  subject: string;
  limit: number;
  windowSeconds: number;
};

export type ThrottleResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

type Bucket = { _id: string; count: number; expiresAt: Date };

/**
 * Three overlapping limits, so guessing is slowed from every direction without letting a stranger
 * lock someone else out:
 *  - per address: stops one machine trying many accounts;
 *  - per account and address: stops one machine hammering one account;
 *  - per account, all addresses, at a higher ceiling: stops a spread-out guessing run.
 */
export function loginThrottleRules(identifier: string, address: string): ThrottleRule[] {
  const account = identifier.trim().toLowerCase();
  return [
    { name: "login-address", subject: address, limit: 30, windowSeconds: 10 * 60 },
    { name: "login-account-address", subject: `${account}|${address}`, limit: 8, windowSeconds: 15 * 60 },
    { name: "login-account", subject: account, limit: 50, windowSeconds: 60 * 60 },
  ];
}

/** The caller's address. Forwarded headers are only believed on Vercel, which overwrites them. */
export function clientAddress(
  headers: Record<string, string | string[] | undefined>,
  remoteAddress?: string,
  trustForwarded = process.env.VERCEL === "1"
): string {
  const forwarded = headers["x-forwarded-for"];
  if (trustForwarded && typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return remoteAddress || "unknown";
}

function bucketKey(rule: ThrottleRule, window: number): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Sign-in throttling requires a server secret");
  const digest = createHmac("sha256", secret).update(`${rule.name}:${rule.subject}`).digest("hex");
  return `${digest}:${window}`;
}

const indexed = new WeakMap<object, Map<string, Promise<void>>>();

async function ensureThrottleIndex(db: Db): Promise<void> {
  let perDatabase = indexed.get(db.client);
  if (!perDatabase) {
    perDatabase = new Map();
    indexed.set(db.client, perDatabase);
  }
  let pending = perDatabase.get(db.databaseName);
  if (!pending) {
    pending = db
      .collection(COLLECTION)
      .createIndex({ expiresAt: 1 }, { name: "auth_throttle_expiry", expireAfterSeconds: 0 })
      .then(() => undefined);
    perDatabase.set(db.databaseName, pending);
    const cache = perDatabase;
    pending.catch(() => cache.delete(db.databaseName));
  }
  await pending;
}

const isDuplicateKey = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === 11000;

/**
 * Counts one attempt against every rule and says whether the caller may go on. The counter stops
 * at the limit (a full bucket no longer matches the update, so the upsert collides and is refused),
 * and the first rule that is full decides the wait.
 */
export async function consumeThrottles(
  db: Db,
  rules: ThrottleRule[],
  now: Date = new Date()
): Promise<ThrottleResult> {
  await ensureThrottleIndex(db);
  const collection = db.collection<Bucket>(COLLECTION);

  for (const rule of rules) {
    const windowMs = rule.windowSeconds * 1000;
    const window = Math.floor(now.getTime() / windowMs);
    const windowEnd = (window + 1) * windowMs;
    let allowed: boolean;
    try {
      const bucket = await collection.findOneAndUpdate(
        { _id: bucketKey(rule, window), count: { $lt: rule.limit } },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(windowEnd + 60_000) } },
        { upsert: true, returnDocument: "after" }
      );
      allowed = bucket !== null && bucket.count <= rule.limit;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      allowed = false;
    }
    if (!allowed) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - now.getTime()) / 1000)) };
    }
  }
  return { allowed: true };
}
