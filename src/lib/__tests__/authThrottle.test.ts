/** @jest-environment node */
import type { Db } from "mongodb";

import {
  clientAddress,
  confirmationThrottleRules,
  consumeThrottles,
  loginThrottleRules,
  passkeyThrottleRules,
  signupThrottleRules,
  type ThrottleRule,
} from "@/lib/authThrottle";

/** Mimics the one Mongo behaviour the limiter relies on: a full bucket no longer matches, so the upsert collides on _id. */
function fakeDb() {
  const docs = new Map<string, { _id: string; count: number; expiresAt: Date }>();
  const indexes: unknown[] = [];
  const db = {
    client: {},
    databaseName: "test",
    collection: () => ({
      createIndex: async (spec: unknown, options: unknown) => {
        indexes.push([spec, options]);
        return "ok";
      },
      findOneAndUpdate: async (
        filter: { _id: string; count: { $lt: number } },
        update: { $setOnInsert: { expiresAt: Date } }
      ) => {
        const doc = docs.get(filter._id);
        if (!doc) {
          const created = { _id: filter._id, count: 1, expiresAt: update.$setOnInsert.expiresAt };
          docs.set(filter._id, created);
          return { ...created };
        }
        if (doc.count >= filter.count.$lt) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
        doc.count += 1;
        return { ...doc };
      },
    }),
  };
  return { db: db as unknown as Db, docs, indexes };
}

const rule = (over: Partial<ThrottleRule> = {}): ThrottleRule => ({ name: "t", subject: "s", limit: 3, windowSeconds: 60, ...over });
const T0 = new Date("2026-11-28T12:00:10.000Z");

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
});

describe("consumeThrottles", () => {
  it("allows up to the limit, then refuses with the time left in the window", async () => {
    const { db } = fakeDb();
    for (let i = 0; i < 3; i++) expect(await consumeThrottles(db, [rule()], T0)).toEqual({ allowed: true });
    expect(await consumeThrottles(db, [rule()], T0)).toEqual({ allowed: false, retryAfterSeconds: 50 });
  });

  it("starts fresh in the next window", async () => {
    const { db } = fakeDb();
    for (let i = 0; i < 4; i++) await consumeThrottles(db, [rule()], T0);
    expect(await consumeThrottles(db, [rule()], new Date(T0.getTime() + 60_000))).toEqual({ allowed: true });
  });

  it("keeps different subjects apart", async () => {
    const { db } = fakeDb();
    for (let i = 0; i < 4; i++) await consumeThrottles(db, [rule({ subject: "a" })], T0);
    expect(await consumeThrottles(db, [rule({ subject: "b" })], T0)).toEqual({ allowed: true });
  });

  it("is decided by the first full rule", async () => {
    const { db } = fakeDb();
    const rules = [rule({ name: "wide", limit: 100 }), rule({ name: "narrow", limit: 1 })];
    expect(await consumeThrottles(db, rules, T0)).toEqual({ allowed: true });
    expect(await consumeThrottles(db, rules, T0)).toMatchObject({ allowed: false });
  });

  it("stores no address or account in the clear, and sets an expiry", async () => {
    const { db, docs, indexes } = fakeDb();
    await consumeThrottles(db, [rule({ subject: "ada@example.com|203.0.113.9" })], T0);
    const [id, doc] = [...docs.entries()][0];
    expect(id).toMatch(/^[0-9a-f]{64}:\d+$/);
    expect(id + JSON.stringify(doc)).not.toMatch(/ada|203\.0\.113/);
    expect(doc.expiresAt.getTime()).toBeGreaterThan(T0.getTime());
    expect(indexes).toEqual([[{ expiresAt: 1 }, expect.objectContaining({ expireAfterSeconds: 0 })]]);
  });

  it("propagates real database errors instead of letting the attempt through", async () => {
    const { db } = fakeDb();
    (db as unknown as { collection: () => unknown }).collection = () => ({
      createIndex: async () => "ok",
      findOneAndUpdate: async () => {
        throw new Error("connection lost");
      },
    });
    await expect(consumeThrottles(db, [rule()], T0)).rejects.toThrow("connection lost");
  });

  it("needs a server secret", async () => {
    delete process.env.JWT_SECRET;
    await expect(consumeThrottles(fakeDb().db, [rule()], T0)).rejects.toThrow(/secret/);
  });
});

describe("loginThrottleRules", () => {
  it("limits by address, by account on one address, and by account overall", () => {
    const rules = loginThrottleRules("  Ada@Example.com ", "203.0.113.9");
    expect(rules.map((r) => r.name)).toEqual(["login-address", "login-account-address", "login-account"]);
    expect(rules[1].subject).toBe("ada@example.com|203.0.113.9");
    expect(rules[2].subject).toBe("ada@example.com");
    expect(rules[1].limit).toBeLessThan(rules[2].limit);
  });
});

describe("clientAddress", () => {
  it("ignores a forwarded header unless it can be trusted", () => {
    const headers = { "x-forwarded-for": "1.2.3.4, 5.6.7.8" };
    expect(clientAddress(headers, "10.0.0.1", false)).toBe("10.0.0.1");
    expect(clientAddress(headers, "10.0.0.1", true)).toBe("1.2.3.4");
    expect(clientAddress({}, undefined, true)).toBe("unknown");
  });
});

describe("per-flow rules", () => {
  const names = (rules: ThrottleRule[]) => rules.map((r) => r.name);

  it("limits sign-up by address and, more tightly, by the inbox it writes to", () => {
    const rules = signupThrottleRules("  Ada@Example.com ", "203.0.113.9");
    expect(names(rules)).toEqual(["signup-address", "signup-email-hour", "signup-email-day"]);
    expect(rules[1].subject).toBe("ada@example.com");
    expect(rules[1].limit).toBeLessThan(rules[0].limit);
  });

  it("limits resending a confirmation by address and by inbox", () => {
    expect(names(confirmationThrottleRules("a@b.co", "203.0.113.9"))).toEqual(["confirm-address", "confirm-email-hour", "confirm-email-day"]);
  });

  it("counts the two passkey steps separately", () => {
    expect(names(passkeyThrottleRules("options", "1.2.3.4"))).toEqual(["passkey-options-address"]);
    expect(names(passkeyThrottleRules("verify", "1.2.3.4"))).toEqual(["passkey-verify-address"]);
  });

  it("never pools everyone under an unknown address", () => {
    expect(names(signupThrottleRules("a@b.co", "unknown"))).toEqual(["signup-email-hour", "signup-email-day"]);
    expect(names(confirmationThrottleRules("a@b.co", "unknown"))).toEqual(["confirm-email-hour", "confirm-email-day"]);
    expect(passkeyThrottleRules("options", "unknown")).toEqual([]);
    expect(names(loginThrottleRules("ada", "unknown"))).toEqual(["login-account"]);
  });
});
