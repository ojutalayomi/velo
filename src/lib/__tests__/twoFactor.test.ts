/** @jest-environment node */
import { totpCode, totpStep } from "@/lib/totp";
import {
  beginSetup,
  confirmSetup,
  disableTwoFactor,
  getTwoFactorStatus,
  isTwoFactorEnabled,
  pendingSecret,
  regenerateRecoveryCodes,
  verifySecondFactor,
} from "@/lib/twoFactor";

type Doc = Record<string, unknown> & { _id: string };
const store = new Map<string, Doc>();

/** Just enough of MongoDB's matching for the filters the module uses. */
function matches(doc: Doc, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === "$or") return (cond as Record<string, unknown>[]).some((f) => matches(doc, f));
    const value = doc[key];
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      const c = cond as Record<string, unknown>;
      if ("$ne" in c) return value !== c.$ne;
      if ("$exists" in c) return (value !== undefined) === c.$exists;
      if ("$lt" in c) return typeof value === "number" && value < (c.$lt as number);
    }
    return Array.isArray(value) ? value.includes(cond) : value === cond;
  });
}

const fake = {
  // A copy, like the real driver: what the code read must not change under it.
  findOne: async (filter: Record<string, unknown>) => {
    const doc = [...store.values()].find((d) => matches(d, filter));
    return doc ? structuredClone(doc) : null;
  },
  updateOne: async (filter: Record<string, unknown>, update: Record<string, any>, options?: { upsert?: boolean }) => {
    let doc = [...store.values()].find((d) => matches(d, filter));
    if (!doc) {
      if (!options?.upsert) return { matchedCount: 0, modifiedCount: 0 };
      if (store.has(filter._id as string)) throw Object.assign(new Error("dup"), { code: 11000 });
      doc = { _id: filter._id as string };
      store.set(doc._id, doc);
    }
    Object.assign(doc, update.$set ?? {});
    for (const k of Object.keys(update.$unset ?? {})) delete doc[k];
    for (const [k, v] of Object.entries(update.$pull ?? {})) doc[k] = (doc[k] as unknown[]).filter((x) => x !== v);
    return { matchedCount: 1, modifiedCount: 1 };
  },
  deleteOne: async (filter: Record<string, unknown>) => void store.delete(filter._id as string),
};

jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { getDb: async () => ({ collection: () => fake }) };
    }
  },
}));

const U = "u1";
const NOW = 1_800_000_000_000;

beforeEach(() => {
  store.clear();
  process.env.JWT_SECRET = "test-secret";
});

async function turnOn(now = NOW) {
  const started = await beginSetup(U);
  if ("error" in started) throw new Error("setup refused");
  const done = await confirmSetup(U, totpCode(started.secret, now), now);
  if (!done) throw new Error("confirm refused");
  return { secret: started.secret, recoveryCodes: done.recoveryCodes };
}

describe("setup", () => {
  it("is off until the first code is confirmed, and the secret is stored encrypted", async () => {
    const started = await beginSetup(U);
    expect("secret" in started).toBe(true);
    expect(await isTwoFactorEnabled(U)).toBe(false);
    const stored = store.get(U)!.secret as string;
    expect(stored).not.toContain((started as { secret: string }).secret);
    expect(await pendingSecret(U)).toBe((started as { secret: string }).secret);
  });

  it("refuses a wrong first code and stays off", async () => {
    await beginSetup(U);
    expect(await confirmSetup(U, "000000", NOW)).toBeNull();
    expect(await isTwoFactorEnabled(U)).toBe(false);
  });

  it("turns on with the right code and hands out ten recovery codes, stored only as hashes", async () => {
    const { recoveryCodes } = await turnOn();
    expect(recoveryCodes).toHaveLength(10);
    expect(await getTwoFactorStatus(U)).toEqual({ enabled: true, recoveryLeft: 10 });
    expect(JSON.stringify([...store.values()])).not.toContain(recoveryCodes[0]);
  });

  it("will not restart setup, and so replace the secret, while it is on", async () => {
    await turnOn();
    expect(await beginSetup(U)).toEqual({ error: "already_enabled" });
  });

  it("restarting an unfinished setup gives a new secret", async () => {
    const a = (await beginSetup(U)) as { secret: string };
    const b = (await beginSetup(U)) as { secret: string };
    expect(a.secret).not.toBe(b.secret);
  });

  it("cannot be confirmed twice", async () => {
    const { secret } = await turnOn();
    expect(await confirmSetup(U, totpCode(secret, NOW + 30_000), NOW + 30_000)).toBeNull();
  });
});

describe("signing in with a code", () => {
  it("accepts the app's code once; the same code again is refused", async () => {
    const { secret } = await turnOn(NOW);
    const later = NOW + 5 * 30_000;
    const code = totpCode(secret, later);
    expect(await verifySecondFactor(U, code, later)).toMatchObject({ ok: true, method: "totp" });
    expect(await verifySecondFactor(U, code, later)).toEqual({ ok: false });
  });

  it("cannot be replayed from an earlier step either", async () => {
    const { secret } = await turnOn(NOW);
    const later = NOW + 5 * 30_000;
    expect((await verifySecondFactor(U, totpCode(secret, later), later)).ok).toBe(true);
    expect((await verifySecondFactor(U, totpCode(secret, later - 30_000), later)).ok).toBe(false);
    expect(store.get(U)!.lastStep).toBe(totpStep(later));
  });

  it("refuses the setup code's own time step right after setup", async () => {
    const { secret } = await turnOn(NOW);
    expect((await verifySecondFactor(U, totpCode(secret, NOW), NOW)).ok).toBe(false);
  });

  it("refuses a wrong code, junk, and an account without two-factor", async () => {
    await turnOn();
    for (const bad of ["000000", "", "abc", undefined, 123456, { $ne: "" }]) {
      expect((await verifySecondFactor(U, bad, NOW)).ok).toBe(false);
    }
    expect((await verifySecondFactor("someone-else", "123456", NOW)).ok).toBe(false);
  });

  it("does not use a setup that was never finished", async () => {
    const started = (await beginSetup(U)) as { secret: string };
    expect((await verifySecondFactor(U, totpCode(started.secret, NOW), NOW)).ok).toBe(false);
  });
});

describe("recovery codes", () => {
  it("work once, typed any reasonable way, and count down", async () => {
    const { recoveryCodes } = await turnOn();
    const code = recoveryCodes[0];
    expect(await verifySecondFactor(U, code.toUpperCase().replace("-", " "), NOW)).toEqual({ ok: true, method: "recovery", recoveryLeft: 9 });
    expect(await verifySecondFactor(U, code, NOW)).toEqual({ ok: false });
    expect(await getTwoFactorStatus(U)).toEqual({ enabled: true, recoveryLeft: 9 });
  });

  it("are replaced as a set, and the old ones stop working", async () => {
    const { recoveryCodes } = await turnOn();
    const fresh = await regenerateRecoveryCodes(U);
    expect(fresh).toHaveLength(10);
    expect((await verifySecondFactor(U, recoveryCodes[1], NOW)).ok).toBe(false);
    expect((await verifySecondFactor(U, fresh![1], NOW)).ok).toBe(true);
  });

  it("cannot be generated for an account without two-factor", async () => {
    expect(await regenerateRecoveryCodes(U)).toBeNull();
  });
});

describe("turning off", () => {
  it("removes everything", async () => {
    await turnOn();
    await disableTwoFactor(U);
    expect(await isTwoFactorEnabled(U)).toBe(false);
    expect(store.size).toBe(0);
  });
});
