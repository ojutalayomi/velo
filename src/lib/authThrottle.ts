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

/** Where the address could not be worked out (no trusted header, no socket). */
export const UNKNOWN_ADDRESS = "unknown";

/**
 * Per-address rules only make sense when there is an address: counting everyone under "unknown"
 * would make one shared bucket and throttle all users together.
 */
const whenKnown = (address: string, rules: ThrottleRule[]) => (address === UNKNOWN_ADDRESS ? [] : rules);

const normalize = (value: string) => value.trim().toLowerCase();

/**
 * Three overlapping limits, so guessing is slowed from every direction without letting a stranger
 * lock someone else out:
 *  - per address: stops one machine trying many accounts;
 *  - per account and address: stops one machine hammering one account;
 *  - per account, all addresses, at a higher ceiling: stops a spread-out guessing run.
 */
export function loginThrottleRules(identifier: string, address: string): ThrottleRule[] {
  const account = normalize(identifier);
  return [
    ...whenKnown(address, [
      { name: "login-address", subject: address, limit: 30, windowSeconds: 10 * 60 },
      { name: "login-account-address", subject: `${account}|${address}`, limit: 8, windowSeconds: 15 * 60 },
    ]),
    { name: "login-account", subject: account, limit: 50, windowSeconds: 60 * 60 },
  ];
}

/**
 * Sign-up creates an account and sends an email, so it is limited by who is asking and, more
 * tightly, by whose inbox it writes to (nobody can use it to flood one address):
 *  - per address: a busy campus or office network still fits;
 *  - per email address, hourly and daily.
 */
export function signupThrottleRules(email: string, address: string): ThrottleRule[] {
  const target = normalize(email);
  return [
    ...whenKnown(address, [{ name: "signup-address", subject: address, limit: 20, windowSeconds: 60 * 60 }]),
    { name: "signup-email-hour", subject: target, limit: 3, windowSeconds: 60 * 60 },
    { name: "signup-email-day", subject: target, limit: 8, windowSeconds: 24 * 60 * 60 },
  ];
}

/** "Send me the confirmation link again": each call sends an email. */
export function confirmationThrottleRules(email: string, address: string): ThrottleRule[] {
  const target = normalize(email);
  return [
    ...whenKnown(address, [{ name: "confirm-address", subject: address, limit: 10, windowSeconds: 60 * 60 }]),
    { name: "confirm-email-hour", subject: target, limit: 3, windowSeconds: 60 * 60 },
    { name: "confirm-email-day", subject: target, limit: 8, windowSeconds: 24 * 60 * 60 },
  ];
}

/** "Email me a reset link": each call may send an email, to an inbox that is not the caller's. */
export function resetRequestThrottleRules(email: string, address: string): ThrottleRule[] {
  const target = normalize(email);
  return [
    ...whenKnown(address, [{ name: "reset-request-address", subject: address, limit: 10, windowSeconds: 60 * 60 }]),
    { name: "reset-request-email-hour", subject: target, limit: 3, windowSeconds: 60 * 60 },
    { name: "reset-request-email-day", subject: target, limit: 8, windowSeconds: 24 * 60 * 60 },
  ];
}

/** Using a reset link (or guessing one): each call costs a password hash. */
export function resetSubmitThrottleRules(address: string): ThrottleRule[] {
  return whenKnown(address, [{ name: "reset-submit-address", subject: address, limit: 20, windowSeconds: 60 * 60 }]);
}

/**
 * Passkey sign-in. Each `options` call stores a challenge in the database, so unthrottled it is a
 * way to fill the collection; `verify` costs a lookup and a signature check. Separate counters, so
 * the two steps of one sign-in do not use each other's allowance.
 */
export function passkeyThrottleRules(step: "options" | "verify", address: string): ThrottleRule[] {
  return whenKnown(address, [
    { name: `passkey-${step}-address`, subject: address, limit: 30, windowSeconds: 10 * 60 },
  ]);
}

/**
 * Social sign-in (NextAuth sign-in and callback), which looks accounts up and can create or link
 * them. Counted per address: there is no account to name before the provider has answered.
 */
export function oauthThrottleRules(address: string): ThrottleRule[] {
  return whenKnown(address, [{ name: "oauth-address", subject: address, limit: 30, windowSeconds: 10 * 60 }]);
}

/**
 * Opening a confirmation link, and using the token that finishes a social sign-in that needs
 * consent. Both are signed and single-purpose, so guessing is not the worry; each call costs
 * database reads, and the second one can start a session.
 */
export function emailLinkThrottleRules(step: "confirm-link" | "provider-consent" | "email-change-link" | "keep-account-link", address: string): ThrottleRule[] {
  return whenKnown(address, [{ name: `${step}-address`, subject: address, limit: 30, windowSeconds: 10 * 60 }]);
}

/**
 * Asking to change the address needs the password (and a code), so every try counts: a few per
 * account whatever the address, a bounded number per address.
 */
export function emailChangeThrottleRules(userId: string, address: string): ThrottleRule[] {
  return [
    ...whenKnown(address, [{ name: "email-change-address", subject: address, limit: 30, windowSeconds: 60 * 60 }]),
    { name: "email-change-account", subject: userId, limit: 8, windowSeconds: 60 * 60 },
  ];
}

/** Asking to delete the account: guesses at the password or emailed code, and (counted apart) codes sent. */
export function accountDeletionThrottleRules(step: "confirm" | "code", userId: string, address: string): ThrottleRule[] {
  return [
    ...whenKnown(address, [{ name: `delete-${step}-address`, subject: address, limit: 30, windowSeconds: 60 * 60 }]),
    { name: `delete-${step}-account`, subject: userId, limit: step === "code" ? 5 : 8, windowSeconds: 60 * 60 },
  ];
}

/**
 * The second step of a sign-in. A six-digit code has only a million values, so guessing is held to a
 * few tries per account (whatever the address) and a bounded number per address.
 */
export function twoFactorThrottleRules(userId: string, address: string): ThrottleRule[] {
  return [
    ...whenKnown(address, [{ name: "2fa-address", subject: address, limit: 30, windowSeconds: 10 * 60 }]),
    { name: "2fa-account", subject: userId, limit: 10, windowSeconds: 15 * 60 },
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
  return remoteAddress || UNKNOWN_ADDRESS;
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
