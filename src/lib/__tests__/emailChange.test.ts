/** @jest-environment node */
import { ObjectId } from "mongodb";

import { hashSecret } from "@/lib/accountTokens";
import { applyAllDueEmailChanges, applyDueEmailChanges, cancelEmailChange, confirmEmailChange, isEmailChangeAllowed, pendingEmailChange, startEmailChange } from "@/lib/emailChange";

import { createFakeUsers } from "./helpers/fakeUsers";

const revoke = jest.fn();
const changedMail = jest.fn();
jest.mock("@/lib/emailChangeMail", () => ({ emailChangedMail: (...a: unknown[]) => changedMail(...a) }));
jest.mock("@/lib/sessions", () => ({ revokeUserSessions: (...a: unknown[]) => revoke(...a) }));

/** Just enough of a collection for `Email_Changes` and `Site_Settings`. */
function fakeCollection() {
  const docs: Record<string, any>[] = [];
  const hit = (d: Record<string, any>, f: Record<string, any>): boolean =>
    Object.entries(f).every(([k, w]) => {
      if (k === "$or") return (w as Record<string, any>[]).some((x) => hit(d, x));
      if (w && typeof w === "object" && "$gt" in w) return d[k] > w.$gt;
      if (w && typeof w === "object" && "$lte" in w) return d[k] <= w.$lte;
      if (Array.isArray(d[k])) return d[k].includes(w);
      return String(d[k]) === String(w);
    });
  const apply = (d: Record<string, any>, u: any) => {
    Object.assign(d, u.$set);
    for (const k of Object.keys(u.$unset ?? {})) delete d[k];
    for (const [k, v] of Object.entries(u.$push ?? {})) d[k] = [...(d[k] ?? []), v];
  };
  return {
    docs,
    findOne: async (f: Record<string, any>) => docs.find((d) => hit(d, f)) ?? null,
    find: (f: Record<string, any>) => ({ limit: (n: number) => ({ toArray: async () => docs.filter((d) => hit(d, f)).slice(0, n) }) }),
    updateOne: async (f: Record<string, any>, u: any, o?: any) => {
      let d = docs.find((x) => hit(x, f));
      if (!d && o?.upsert) docs.push((d = { ...f }));
      if (d) apply(d, u);
    },
    findOneAndUpdate: async (f: Record<string, any>, u: any) => {
      const d = docs.find((x) => hit(x, f));
      if (d) apply(d, u);
      return d ?? null;
    },
    deleteOne: async (f: Record<string, any>) => {
      const i = docs.findIndex((d) => hit(d, f));
      if (i >= 0) docs.splice(i, 1);
    },
    findOneAndDelete: async (f: Record<string, any>) => {
      const i = docs.findIndex((d) => hit(d, f));
      return i >= 0 ? docs.splice(i, 1)[0] : null;
    },
  };
}

let users: ReturnType<typeof createFakeUsers>;
let cols: Record<string, ReturnType<typeof fakeCollection>>;
const id = new ObjectId();

jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => users.collection, getDb: async () => ({ collection: (n: string) => cols[n] }) };
    }
  },
}));

const NOW = 1_800_000_000_000;
beforeEach(() => {
  revoke.mockReset().mockResolvedValue(3);
  changedMail.mockReset().mockResolvedValue(undefined);
  cols = { Email_Changes: fakeCollection(), Site_Settings: fakeCollection() };
  users = createFakeUsers([{ _id: id, email: "old@example.com", firstname: "Ada", lastname: "L", isEmailConfirmed: true }]);
});

describe("starting a change", () => {
  it("stores only hashes, and a new request replaces the old one", async () => {
    const first = await startEmailChange(String(id), "a@example.com", NOW);
    const row = cols.Email_Changes.docs[0];
    expect(row).toMatchObject({ newEmail: "a@example.com", confirmHash: hashSecret(first.confirmSecret), cancelHashes: [hashSecret(first.cancelSecret)], status: "unconfirmed" });
    expect(JSON.stringify(row)).not.toContain(first.confirmSecret);
    expect(first.expiresAt).toBe(NOW + 60 * 60 * 1000);

    const second = await startEmailChange(String(id), "b@example.com", NOW + 1000);
    expect(cols.Email_Changes.docs).toHaveLength(1);
    expect(await confirmEmailChange(first.confirmSecret, NOW + 2000)).toEqual({ ok: false, reason: "invalid" });
    expect((await confirmEmailChange(second.confirmSecret, NOW + 2000)).ok).toBe(true);
  });

  it("reports what is waiting until it runs out", async () => {
    await startEmailChange(String(id), "a@example.com", NOW);
    expect(await pendingEmailChange(String(id), NOW + 1000)).toMatchObject({ newEmail: "a@example.com", held: false });
    expect(await pendingEmailChange(String(id), NOW + 61 * 60 * 1000)).toBeNull();
  });
});

const HOLD = 24 * 60 * 60 * 1000;

describe("confirming (starts the hold)", () => {
  it("changes nothing on the account yet, and works once", async () => {
    const { confirmSecret } = await startEmailChange(String(id), "new@example.com", NOW);
    const out = await confirmEmailChange(confirmSecret, NOW + 1000);
    expect(out).toMatchObject({ ok: true, oldEmail: "old@example.com", newEmail: "new@example.com", applyAt: NOW + 1000 + HOLD });
    expect(users.docs[0].email).toBe("old@example.com");
    expect(revoke).not.toHaveBeenCalled();
    expect(await pendingEmailChange(String(id), NOW + 2000)).toEqual({ newEmail: "new@example.com", held: true, applyAt: NOW + 1000 + HOLD });
    expect(await confirmEmailChange(confirmSecret, NOW + 2000)).toEqual({ ok: false, reason: "invalid" });
  });

  it("refuses an expired link", async () => {
    const { confirmSecret } = await startEmailChange(String(id), "new@example.com", NOW);
    expect(await confirmEmailChange(confirmSecret, NOW + 61 * 60 * 1000)).toEqual({ ok: false, reason: "invalid" });
    expect(cols.Email_Changes.docs[0].status).toBe("unconfirmed");
  });

  it("refuses, and drops the request, when someone else already has the address", async () => {
    const { confirmSecret } = await startEmailChange(String(id), "new@example.com", NOW);
    users.docs.push({ _id: new ObjectId(), email: "NEW@example.com" });
    expect(await confirmEmailChange(confirmSecret, NOW + 1000)).toEqual({ ok: false, reason: "taken" });
    expect(cols.Email_Changes.docs).toHaveLength(0);
  });

  it("stops when an admin turned email changes off, and keeps the request", async () => {
    const { confirmSecret } = await startEmailChange(String(id), "new@example.com", NOW);
    cols.Site_Settings.docs.push({ _id: "site", allowEmailChange: false });
    expect(await confirmEmailChange(confirmSecret, NOW + 1000)).toEqual({ ok: false, reason: "disabled" });
    expect(cols.Email_Changes.docs[0].status).toBe("unconfirmed");
  });
});

describe("applying after the hold", () => {
  const held = async () => {
    const { confirmSecret } = await startEmailChange(String(id), "new@example.com", NOW);
    return (await confirmEmailChange(confirmSecret, NOW + 1000)) as Extract<Awaited<ReturnType<typeof confirmEmailChange>>, { ok: true }>;
  };
  const DUE = NOW + 1000 + HOLD;

  it("does nothing before the 24 hours are over", async () => {
    await held();
    await applyDueEmailChanges({ email: "old@example.com" }, DUE - 1);
    expect(users.docs[0].email).toBe("old@example.com");
    expect(revoke).not.toHaveBeenCalled();
  });

  it.each([
    ["the new address", { email: "New@Example.com" }],
    ["the old address", { email: "old@example.com" }],
    ["the owner opening settings", { userId: String(id) }],
  ])("applies it when %s is used, ends every session and tells the old address", async (_n, who) => {
    await held();
    await applyDueEmailChanges(who, DUE);
    expect(users.docs[0]).toMatchObject({ email: "new@example.com", isEmailConfirmed: true });
    expect(revoke).toHaveBeenCalledWith(String(id));
    expect(changedMail).toHaveBeenCalledWith("old@example.com", expect.anything(), "new@example.com", expect.stringContaining("/help-support"), expect.any(Date));
    expect(cols.Email_Changes.docs).toHaveLength(0);
  });

  it("applies once, however many sign-ins race", async () => {
    await held();
    await Promise.all([applyDueEmailChanges({ email: "old@example.com" }, DUE), applyDueEmailChanges({ email: "new@example.com" }, DUE)]);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("leaves other addresses alone", async () => {
    await held();
    await applyDueEmailChanges({ email: "someone@else.com" }, DUE);
    expect(users.docs[0].email).toBe("old@example.com");
  });

  it("waits while an admin has email changes off, then applies when they are back on", async () => {
    await held();
    cols.Site_Settings.docs.push({ _id: "site", allowEmailChange: false });
    await applyDueEmailChanges({ userId: String(id) }, DUE);
    expect(users.docs[0].email).toBe("old@example.com");
    expect(cols.Email_Changes.docs).toHaveLength(1);
    cols.Site_Settings.docs[0].allowEmailChange = true;
    await applyDueEmailChanges({ userId: String(id) }, DUE);
    expect(users.docs[0].email).toBe("new@example.com");
  });

  it("drops the change if the address was taken during the hold", async () => {
    await held();
    users.docs.push({ _id: new ObjectId(), email: "new@example.com" });
    await applyDueEmailChanges({ userId: String(id) }, DUE);
    expect(users.docs[0].email).toBe("old@example.com");
    expect(cols.Email_Changes.docs).toHaveLength(0);
    expect(revoke).not.toHaveBeenCalled();
  });

  it("never throws", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    cols = {} as never;
    await expect(applyDueEmailChanges({ userId: String(id) }, DUE)).resolves.toBeUndefined();
    log.mockRestore();
  });
});

describe("the scheduled sweep", () => {
  const other = new ObjectId();
  it("applies every change that is due, and only those", async () => {
    users.docs.push({ _id: other, email: "two@example.com", firstname: "Bo", lastname: "K" });
    const a = await startEmailChange(String(id), "new@example.com", NOW);
    const b = await startEmailChange(String(other), "newer@example.com", NOW);
    await confirmEmailChange(a.confirmSecret, NOW + 1000);
    await confirmEmailChange(b.confirmSecret, NOW + 2 * HOLD); // confirmed later: not due yet
    const out = await applyAllDueEmailChanges(NOW + 1000 + HOLD);
    expect(out).toEqual({ due: 1, applied: 1, failed: 0 });
    expect(users.docs.map((u) => u.email)).toEqual(["new@example.com", "two@example.com"]);
    expect(await applyAllDueEmailChanges(NOW + 1000 + HOLD)).toEqual({ due: 0, applied: 0, failed: 0 });
  });

  it("counts a row it cannot apply and carries on with the rest", async () => {
    users.docs.push({ _id: other, email: "two@example.com" });
    const a = await startEmailChange(String(id), "new@example.com", NOW);
    const b = await startEmailChange(String(other), "newer@example.com", NOW);
    await confirmEmailChange(a.confirmSecret, NOW + 1000);
    await confirmEmailChange(b.confirmSecret, NOW + 1000);
    revoke.mockRejectedValueOnce(new Error("redis down"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const out = await applyAllDueEmailChanges(NOW + 1000 + HOLD);
    log.mockRestore();
    expect(out).toEqual({ due: 2, applied: 1, failed: 1 });
  });

  it("takes a limited batch", async () => {
    const a = await startEmailChange(String(id), "new@example.com", NOW);
    await confirmEmailChange(a.confirmSecret, NOW + 1000);
    expect((await applyAllDueEmailChanges(NOW + 1000 + HOLD, 0)).due).toBe(0);
  });
});

describe("cancelling", () => {
  it("drops the request from the old address's link, even after the confirm link ran out", async () => {
    const { cancelSecret, confirmSecret } = await startEmailChange(String(id), "new@example.com", NOW);
    expect(await cancelEmailChange(cancelSecret)).toEqual({ ok: true, userId: String(id) });
    expect(await confirmEmailChange(confirmSecret, NOW + 1000)).toEqual({ ok: false, reason: "invalid" });
    expect(await cancelEmailChange(cancelSecret)).toEqual({ ok: false });
  });

  it("still works during the hold, with the first link or the one sent on confirming", async () => {
    for (const useFresh of [false, true]) {
      const first = await startEmailChange(String(id), "new@example.com", NOW);
      const out = (await confirmEmailChange(first.confirmSecret, NOW + 1000)) as { cancelSecret: string };
      expect((await cancelEmailChange(useFresh ? out.cancelSecret : first.cancelSecret)).ok).toBe(true);
      expect(cols.Email_Changes.docs).toHaveLength(0);
    }
  });
});

describe("the admin switch", () => {
  it("is on unless switched off", async () => {
    expect(await isEmailChangeAllowed()).toBe(true);
    cols.Site_Settings.docs.push({ _id: "site", allowEmailChange: false });
    expect(await isEmailChangeAllowed()).toBe(false);
  });
});
