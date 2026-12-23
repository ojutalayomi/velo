/** @jest-environment node */

import { getSession, verifyToken, verifyTokenIgnoringSuspension } from "../auth";
import { clearSessionCache, forgetSession, isSessionActive, LAST_ACTIVE_WRITE_MS, legacyRowUpgrade, revokeUserSessions, SESSION_CACHE_MS } from "../sessions";
import { clearSuspensionCache } from "../suspension";

import { hashSecret } from "@/lib/accountTokens";

import { createFakeTokens, hashedRow, legacyRow } from "./helpers/fakeTokens";

const closeUserSockets = jest.fn();
let tokens: ReturnType<typeof createFakeTokens>;

jest.mock("jose", () => ({
  SignJWT: class {},
  jwtVerify: async (token: string) => {
    if (!token.startsWith("valid:")) throw new Error("bad token");
    return { payload: token === "valid:" ? {} : { _id: token.slice(6).split("#")[0] } };
  },
}));
jest.mock("bson", () => ({ ObjectId: class {} }));
const mockCookies = jest.fn();
jest.mock("next/headers", () => ({ cookies: (...a: unknown[]) => mockCookies(...a), headers: jest.fn() }));
jest.mock("next-auth/providers/google", () => jest.fn());
jest.mock("uuid", () => ({ v4: () => "id" }));
jest.mock("../class/User", () => ({ SocialMediaUser: class {}, UserSchema: class {} }));
jest.mock("mongodb", () => ({ ObjectId: class { static isValid() { return true; } } }));
const applyDue = jest.fn();
jest.mock("@/lib/emailChange", () => ({ applyDueEmailChanges: (...a: unknown[]) => applyDue(...a) }));
jest.mock("@/lib/socket", () => ({ closeUserSockets: (...a: unknown[]) => closeUserSockets(...a) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne: async () => ({ suspended: false }) }), tokens: () => tokens.collection };
    }
  },
}));

// "valid:<user>#<device>" is a correctly signed token; the part after # only tells devices apart.
const A1 = "valid:aaaaaaaaaaaaaaaaaaaaaaaa#1";
const A2 = "valid:aaaaaaaaaaaaaaaaaaaaaaaa#2";
const B1 = "valid:bbbbbbbbbbbbbbbbbbbbbbbb#1";
const UA = "aaaaaaaaaaaaaaaaaaaaaaaa";
const UB = "bbbbbbbbbbbbbbbbbbbbbbbb";

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
  tokens = createFakeTokens([hashedRow(1, A1, UA), hashedRow(2, A2, UA), hashedRow(3, B1, UB)]);
  closeUserSockets.mockReset().mockResolvedValue(true);
  clearSessionCache();
  clearSuspensionCache();
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe("verifyToken", () => {
  it("accepts a signed token whose session row exists", async () => {
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
  });

  it("refuses a correctly signed token with no session row (signed out, removed, reset)", async () => {
    tokens.rows.splice(0, 1);
    expect(await verifyToken(A1)).toBeNull();
    expect(await verifyTokenIgnoringSuspension(A1)).toBeNull();
  });

  it("does not accept another user's row for this token", async () => {
    tokens.rows[0].userId = UB;
    expect(await verifyToken(A1)).toBeNull();
  });

  it("refuses a token with no user id in it, and one that is not signed", async () => {
    expect(await verifyToken("valid:")).toBeNull();
    expect(await verifyToken("forged")).toBeNull();
  });

  it("keeps working when the database cannot be reached (an outage signs nobody out)", async () => {
    tokens.collection.findOne.mockRejectedValueOnce(new Error("db down"));
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
  });
});

describe("the short memory", () => {
  it("asks the database once for a burst of requests", async () => {
    for (let i = 0; i < 5; i++) expect(await isSessionActive(A1, UA)).toBe(true);
    expect(tokens.collection.findOne).toHaveBeenCalledTimes(1);
  });

  it("notices a revoked session once the window passes, even on an instance that did not revoke it", async () => {
    const now = Date.now();
    const spy = jest.spyOn(Date, "now").mockReturnValue(now);
    expect(await isSessionActive(A1, UA)).toBe(true);
    tokens.rows.splice(0, 1); // another instance deleted the row
    expect(await isSessionActive(A1, UA)).toBe(true); // still remembered
    spy.mockReturnValue(now + SESSION_CACHE_MS + 1);
    expect(await isSessionActive(A1, UA)).toBe(false);
  });

  it("is forgotten at once on the instance that ends the session", async () => {
    expect(await isSessionActive(A1, UA)).toBe(true);
    tokens.rows.splice(0, 1);
    forgetSession(A1);
    expect(await isSessionActive(A1, UA)).toBe(false);
  });

  it("never lets one user's remembered session vouch for another user's", async () => {
    expect(await isSessionActive(A1, UA)).toBe(true);
    expect(await isSessionActive(A1, UB)).toBe(false);
  });
});

describe("due email change", () => {
  beforeEach(() => applyDue.mockReset().mockResolvedValue(undefined));
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it("is checked for the account when the activity is recorded, not on every request", async () => {
    for (let i = 0; i < 5; i++) await isSessionActive(A1, UA);
    await settle();
    expect(applyDue).toHaveBeenCalledTimes(1);
    expect(applyDue).toHaveBeenCalledWith({ userId: UA });
  });

  it("never turns a failed check into a failed request", async () => {
    applyDue.mockRejectedValue(new Error("db down"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await isSessionActive(A1, UA)).toBe(true);
    await settle();
    log.mockRestore();
  });
});

describe("last active", () => {
  const writes = () => tokens.collection.updateOne.mock.calls.filter(([, u]) => (u as { $set?: object }).$set && "lastActiveAt" in (u as { $set: object }).$set);

  it("is recorded when a session is first used, once for a burst of requests", async () => {
    for (let i = 0; i < 5; i++) await isSessionActive(A1, UA);
    expect(writes()).toHaveLength(1);
    expect(tokens.rows[0].lastActiveAt).toBeTruthy();
  });

  it("is not rewritten while the last write is recent, but is once it is stale", async () => {
    const now = Date.now();
    const spy = jest.spyOn(Date, "now").mockReturnValue(now);
    await isSessionActive(A1, UA);
    spy.mockReturnValue(now + SESSION_CACHE_MS + 1); // past the short memory, still within the write interval
    await isSessionActive(A1, UA);
    expect(writes()).toHaveLength(1);
    spy.mockReturnValue(now + LAST_ACTIVE_WRITE_MS + SESSION_CACHE_MS);
    await isSessionActive(A1, UA);
    expect(writes()).toHaveLength(2);
    spy.mockRestore();
  });

  it("never turns a failed write into a failed request", async () => {
    tokens.collection.updateOne.mockRejectedValueOnce(new Error("write failed"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await isSessionActive(A1, UA)).toBe(true);
  });
});

describe("revokeUserSessions", () => {
  it("ends every session of that user and no one else's, immediately", async () => {
    expect(await verifyToken(A1)).not.toBeNull();
    expect(await verifyToken(A2)).not.toBeNull();
    expect(await revokeUserSessions(UA)).toBe(2);
    expect(await verifyToken(A1)).toBeNull();
    expect(await verifyToken(A2)).toBeNull();
    expect(await verifyToken(B1)).not.toBeNull();
    expect(tokens.rows).toHaveLength(1);
  });

  it("closes the user's live sockets", async () => {
    await revokeUserSessions(UA);
    expect(closeUserSockets).toHaveBeenCalledWith(UA);
  });

  it("closes everyone's connections but the device that asked, which keeps its own", async () => {
    await revokeUserSessions(UA, { exceptToken: A1 });
    expect(closeUserSockets).toHaveBeenCalledWith(UA, { exceptSid: hashSecret(A1) });
  });

  it("can keep the device that asked", async () => {
    await verifyToken(A1);
    expect(await revokeUserSessions(UA, { exceptToken: A1 })).toBe(1);
    expect(await verifyToken(A1)).not.toBeNull();
    expect(await verifyToken(A2)).toBeNull();
    expect(tokens.rows.map((r) => r.tokenHash).sort()).toEqual([hashSecret(A1), hashSecret(B1)].sort());
  });
});

describe("what the database holds", () => {
  it("is found by the hash of the token, never by the token itself", async () => {
    await verifyToken(A1);
    const filter = JSON.stringify(tokens.collection.findOne.mock.calls[0][0]);
    expect(filter).toContain(hashSecret(A1));
  });

  it("a row made now has no raw token to find", async () => {
    expect(JSON.stringify(tokens.rows)).not.toContain("valid:");
  });
});

describe("rows from before hashing", () => {
  beforeEach(() => {
    tokens = createFakeTokens([legacyRow(1, A1, UA), legacyRow(2, A2, UA), legacyRow(3, B1, UB)]);
  });

  it("still sign in, and nobody is logged out by the change", async () => {
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
    expect(await verifyToken(B1)).toMatchObject({ _id: UB });
  });

  it("have the raw token replaced by its hash the first time they are used", async () => {
    await verifyToken(A1);
    expect(tokens.rows[0]).toEqual(expect.objectContaining({ tokenHash: hashSecret(A1) }));
    expect(tokens.rows[0].token).toBeUndefined();
    expect(tokens.rows[1].token).toBe(A2); // not used yet, still raw
  });

  it("keep working after they are hashed", async () => {
    await verifyToken(A1);
    clearSessionCache();
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
  });

  it("are still ended by a revoke, and the current device is still kept", async () => {
    expect(await revokeUserSessions(UA, { exceptToken: A1 })).toBe(1);
    expect(tokens.rows.map((r) => r.token ?? r.tokenHash)).toEqual([A1, B1]);
    clearSessionCache();
    expect(await verifyToken(A1)).not.toBeNull();
    expect(await verifyToken(A2)).toBeNull();
  });

  it("are still ended by a full revoke", async () => {
    await revokeUserSessions(UA);
    clearSessionCache();
    expect(await verifyToken(A1)).toBeNull();
    expect(await verifyToken(A2)).toBeNull();
    expect(await verifyToken(B1)).not.toBeNull();
  });

  it("a failed upgrade does not sign the person out", async () => {
    tokens.collection.updateOne.mockRejectedValueOnce(new Error("write failed"));
    expect(await verifyToken(A1)).toMatchObject({ _id: UA });
  });
});

describe("legacyRowUpgrade", () => {
  it("swaps the raw token for its hash, and only touches the row if it is unchanged", () => {
    const { filter, update } = legacyRowUpgrade({ _id: "id1" as never, token: "raw" });
    expect(filter).toEqual({ _id: "id1", token: "raw" });
    expect(update).toEqual({ $set: { tokenHash: hashSecret("raw") }, $unset: { token: "" } });
  });

  it("gives the same hash that sign-in stores", () => {
    expect(legacyRowUpgrade({ _id: "x" as never, token: A1 }).update.$set.tokenHash).toBe(hashSecret(A1));
  });
});

describe("getSession", () => {
  const cookie = (value?: string) => mockCookies.mockResolvedValue({ get: () => (value ? { value } : undefined) });

  it("names the user and the session, as the hash that identifies its row", async () => {
    cookie(A1);
    expect(await getSession()).toEqual({ userId: UA, sid: hashSecret(A1) });
    expect(tokens.rows.some((r) => r.tokenHash === hashSecret(A1))).toBe(true);
  });

  it("reads a cookie the way the rest of the app does (URL-encoded, quoted)", async () => {
    cookie(encodeURIComponent(`"${A1}"`));
    expect(await getSession()).toEqual({ userId: UA, sid: hashSecret(A1) });
  });

  it("is null with no cookie, an unsigned token, or a session that has been ended", async () => {
    cookie(undefined);
    expect(await getSession()).toBeNull();
    cookie("forged");
    expect(await getSession()).toBeNull();
    cookie(A1);
    await revokeUserSessions(UA);
    expect(await getSession()).toBeNull();
  });
});
